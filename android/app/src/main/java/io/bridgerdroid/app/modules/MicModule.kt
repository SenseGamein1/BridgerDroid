package io.bridgerdroid.app.modules

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.core.content.ContextCompat
import com.google.protobuf.ByteString
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.AudioStreamDirection
import io.bridgerdroid.app.proto.AudioStreamPacket
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.sqrt

data class MicStateUi(
    val streaming: Boolean = false,
    val muted: Boolean = false,
    val sampleRateHz: Int = 16000,
    val gain: Float = 1.2f,
    val vuLevel: Float = 0f,
    val error: String? = null
)

/**
 * Dedicated Mic-Only module (zero camera access).
 * Streams low-latency mono PCM16-LE frames over the encrypted TLS 1.3 session.
 */
class MicModule(
    private val context: Context,
    private val session: SessionClient
) {
    private val _state = MutableStateFlow(MicStateUi())
    val state: StateFlow<MicStateUi> = _state.asStateFlow()

    private var inboundJob: Job? = null
    private var captureJob: Job? = null
    private var seq = 1L

    fun startListener(scope: CoroutineScope) {
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collectLatest { env ->
                if (env.hasAudioControl()) {
                    val ctrl = env.audioControl
                    if (ctrl.direction == AudioStreamDirection.AUDIO_PHONE_MIC_TO_PC) {
                        if (ctrl.start) {
                            setGain(ctrl.gain.takeIf { it > 0f } ?: _state.value.gain)
                            setMuted(ctrl.mute)
                            startStreaming(scope, ctrl.sampleRate.takeIf { it >= 16000 } ?: 16000)
                        } else {
                            stopStreaming()
                        }
                    }
                }
            }
        }
    }

    fun stopAll() {
        stopStreaming()
        inboundJob?.cancel()
        inboundJob = null
    }

    fun setMuted(muted: Boolean) {
        _state.value = _state.value.copy(muted = muted)
    }

    fun setGain(gain: Float) {
        _state.value = _state.value.copy(gain = gain.coerceIn(0.4f, 3.5f))
    }

    fun setSampleRate(hz: Int) {
        val clamped = if (hz >= 44100) 48000 else 16000
        _state.value = _state.value.copy(sampleRateHz = clamped)
    }

    @SuppressLint("MissingPermission")
    fun startStreaming(scope: CoroutineScope, requestedRate: Int = _state.value.sampleRateHz): Boolean {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            _state.value = _state.value.copy(error = "Microphone permission required")
            DiagnosticsLog.warn("Mic", "RECORD_AUDIO not granted")
            return false
        }
        stopStreaming()

        val sampleRate = if (requestedRate >= 44100) 48000 else 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) {
            _state.value = _state.value.copy(error = "AudioRecord unavailable on this device")
            return false
        }
        val chunkBytes = (sampleRate / 50) * 2 // 20ms frame (mono PCM16)
        val bufferSize = maxOf(minBuf * 2, chunkBytes * 4)

        val recorder = runCatching {
            AudioRecord(
                MediaRecorder.AudioSource.MIC,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize
            )
        }.getOrNull()

        if (recorder == null || recorder.state != AudioRecord.STATE_INITIALIZED) {
            recorder?.release()
            _state.value = _state.value.copy(error = "Could not initialize microphone")
            return false
        }

        _state.value = _state.value.copy(
            streaming = true,
            sampleRateHz = sampleRate,
            vuLevel = 0f,
            error = null
        )
        DiagnosticsLog.info("Mic", "Mic-Only stream started (${sampleRate} Hz mono PCM16)")

        captureJob = scope.launch(Dispatchers.IO) {
            val raw = ByteArray(chunkBytes)
            try {
                recorder.startRecording()
                while (isActive && _state.value.streaming) {
                    val read = recorder.read(raw, 0, raw.size)
                    if (read <= 0) continue

                    val cur = _state.value
                    var sumSq = 0.0
                    val payload = if (cur.muted) {
                        ByteArray(read)
                    } else {
                        val gain = cur.gain
                        val out = ByteArray(read)
                        var i = 0
                        while (i + 1 < read) {
                            val lo = raw[i].toInt() and 0xFF
                            val hi = raw[i + 1].toInt()
                            val sample = ((hi shl 8) or lo).toShort().toFloat() * gain
                            val clamped = sample.coerceIn(-32768f, 32767f).toInt().toShort()
                            val norm = clamped / 32768.0
                            sumSq += norm * norm
                            out[i] = (clamped.toInt() and 0xFF).toByte()
                            out[i + 1] = ((clamped.toInt() shr 8) and 0xFF).toByte()
                            i += 2
                        }
                        out
                    }
                    val rms = if (read >= 2 && !cur.muted) {
                        (sqrt(sumSq / (read / 2.0)) * 2.4).coerceIn(0.0, 1.0).toFloat()
                    } else 0f
                    _state.value = _state.value.copy(vuLevel = rms)

                    if (session.state.value.connected) {
                        val pktSeq = seq++
                        session.sendEnvelope(scope) {
                            setAudioPacket(
                                AudioStreamPacket.newBuilder()
                                    .setDirection(AudioStreamDirection.AUDIO_PHONE_MIC_TO_PC)
                                    .setSeq(pktSeq)
                                    .setOpusFrame(ByteString.copyFrom(payload))
                            )
                        }
                    }
                }
            } catch (e: Exception) {
                DiagnosticsLog.warn("Mic", "Mic capture error: ${e.message}")
            } finally {
                runCatching { recorder.stop() }
                runCatching { recorder.release() }
                _state.value = _state.value.copy(streaming = false, vuLevel = 0f)
                DiagnosticsLog.info("Mic", "Mic-Only stream stopped")
            }
        }
        return true
    }

    fun stopStreaming() {
        _state.value = _state.value.copy(streaming = false, vuLevel = 0f)
        captureJob?.cancel()
        captureJob = null
    }
}
