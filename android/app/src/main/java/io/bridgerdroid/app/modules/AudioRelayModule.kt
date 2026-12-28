package io.bridgerdroid.app.modules

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.AudioStreamDirection
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

data class AudioRelayUiState(
    val active: Boolean = false,
    val sampleRateHz: Int = 48000,
    val volume: Float = 1.0f,
    val muted: Boolean = false,
    val bufferMs: Int = 80,
    val packetsReceived: Long = 0L
)

class AudioRelayModule(private val session: SessionClient) {
    private val _state = MutableStateFlow(AudioRelayUiState())
    val state: StateFlow<AudioRelayUiState> = _state.asStateFlow()

    private var inboundJob: Job? = null
    private var track: AudioTrack? = null
    private var trackSampleRate = 0

    fun startListener(scope: CoroutineScope) {
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collectLatest { env ->
                when {
                    env.hasAudioControl() && env.audioControl.direction == AudioStreamDirection.AUDIO_PC_SYS_TO_PHONE -> {
                        val ctrl = env.audioControl
                        if (ctrl.start) {
                            val sr = ctrl.sampleRate.coerceIn(16000, 48000)
                            ensureTrack(sr)
                            _state.value = _state.value.copy(active = true, sampleRateHz = sr)
                            DiagnosticsLog.info("AudioRelay", "PC Audio -> Phone active ($sr Hz)")
                        } else {
                            stopPlayback()
                        }
                    }
                    env.hasAudioPacket() && env.audioPacket.direction == AudioStreamDirection.AUDIO_PC_SYS_TO_PHONE -> {
                        if (!_state.value.active) {
                            ensureTrack(_state.value.sampleRateHz)
                            _state.value = _state.value.copy(active = true)
                        }
                        writePcm(env.audioPacket.opusFrame.toByteArray())
                    }
                }
            }
        }
    }

    fun setVolume(vol: Float) {
        _state.value = _state.value.copy(volume = vol.coerceIn(0f, 1.5f))
    }

    fun setMuted(muted: Boolean) {
        _state.value = _state.value.copy(muted = muted)
    }

    fun setBufferMs(ms: Int) {
        val clamped = ms.coerceIn(40, 300)
        _state.value = _state.value.copy(bufferMs = clamped)
        if (_state.value.active) {
            releaseTrack()
            ensureTrack(_state.value.sampleRateHz)
        }
    }

    fun requestRelay(scope: CoroutineScope, start: Boolean, sampleRate: Int = 48000) {
        if (!start) {
            stopPlayback()
        } else {
            ensureTrack(sampleRate)
            _state.value = _state.value.copy(active = true, sampleRateHz = sampleRate)
        }
        session.sendEnvelope(scope) {
            setAudioControl(
                io.bridgerdroid.app.proto.AudioStreamControl.newBuilder()
                    .setDirection(AudioStreamDirection.AUDIO_PC_SYS_TO_PHONE)
                    .setStart(start)
                    .setSampleRate(sampleRate)
            )
        }
    }

    fun stopPlayback() {
        releaseTrack()
        _state.value = _state.value.copy(active = false)
    }

    fun stopAll() {
        inboundJob?.cancel()
        inboundJob = null
        stopPlayback()
    }

    private fun ensureTrack(sampleRate: Int) {
        if (track != null && trackSampleRate == sampleRate) return
        releaseTrack()
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3840)
        val targetBytes = ((sampleRate * 2 * _state.value.bufferMs) / 1000).coerceAtLeast(minBuf)
        val built = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(targetBytes)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        built.play()
        track = built
        trackSampleRate = sampleRate
    }

    private fun writePcm(raw: ByteArray) {
        val t = track ?: return
        val st = _state.value
        if (st.muted || raw.size < 2) return
        val vol = st.volume
        val out = if (kotlin.math.abs(vol - 1.0f) < 0.02f) {
            raw
        } else {
            val scaled = ByteArray(raw.size)
            var i = 0
            while (i + 1 < raw.size) {
                val lo = raw[i].toInt() and 0xFF
                val hi = raw[i + 1].toInt()
                val sample = (hi shl 8) or lo
                val adjusted = (sample * vol).roundToInt().coerceIn(-32768, 32767)
                scaled[i] = (adjusted and 0xFF).toByte()
                scaled[i + 1] = ((adjusted shr 8) and 0xFF).toByte()
                i += 2
            }
            scaled
        }
        runCatching { t.write(out, 0, out.size, AudioTrack.WRITE_NON_BLOCKING) }
        _state.value = _state.value.copy(packetsReceived = st.packetsReceived + 1)
    }

    private fun releaseTrack() {
        runCatching {
            track?.pause()
            track?.flush()
            track?.release()
        }
        track = null
        trackSampleRate = 0
    }
}
