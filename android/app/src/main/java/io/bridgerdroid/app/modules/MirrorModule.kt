package io.bridgerdroid.app.modules

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.view.Surface
import com.google.protobuf.ByteString
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.AudioStreamDirection
import io.bridgerdroid.app.proto.AudioStreamPacket
import io.bridgerdroid.app.proto.MirrorVideoFrame
import io.bridgerdroid.app.tiles.MirrorConsentActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class MirrorParams(
    val maxDimension: Int = 540,
    val maxFps: Int = 30,
    val bitrateBps: Int = 2_000_000,
    val screenOff: Boolean = true,
    val forwardAudio: Boolean = true,
    val codec: String = "h264"
)

/**
 * Hardware-accelerated Android screen mirroring (MediaProjection + VirtualDisplay + MediaCodec H.264)
 * with optional Android 10+ AudioPlaybackCapture forwarding and AMOLED screen-off overlay signaling.
 */
class MirrorModule(
    private val context: Context,
    private val session: SessionClient
) {
    private val _active = MutableStateFlow(false)
    val active: StateFlow<Boolean> = _active.asStateFlow()

    private val _screenOffOverlay = MutableStateFlow(false)
    val screenOffOverlay: StateFlow<Boolean> = _screenOffOverlay.asStateFlow()

    private val _lastError = MutableStateFlow<String?>(null)
    val lastError: StateFlow<String?> = _lastError.asStateFlow()

    @Volatile private var pendingParams = MirrorParams()
    @Volatile private var ownerScope: CoroutineScope? = null
    private var inboundJob: Job? = null
    private var encodeJob: Job? = null
    private var audioJob: Job? = null
    private var projection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    @Volatile private var cachedConfigNal: ByteArray? = null
    private val sendingFrame = java.util.concurrent.atomic.AtomicBoolean(false)
    private var codec: MediaCodec? = null
    private var inputSurface: Surface? = null
    private var jpegReader: android.media.ImageReader? = null
    private var jpegThread: android.os.HandlerThread? = null
    private var audioSeq = 1L

    fun startListener(scope: CoroutineScope) {
        ownerScope = scope
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collect { env ->
                if (env.hasMirrorControl()) {
                    val c = env.mirrorControl
                    if (c.start) {
                        if (c.requestIdr && c.maxDimension == 0) {
                            if (_active.value) requestKeyFrame()
                            return@collect
                        }
                        val params = MirrorParams(
                            maxDimension = c.maxDimension.coerceIn(360, 1080),
                            maxFps = c.maxFps.coerceIn(15, 60),
                            bitrateBps = c.bitrateBps.coerceIn(800_000, 14_000_000),
                            screenOff = c.screenOff,
                            forwardAudio = c.forwardAudio,
                            codec = if (c.codec.equals("jpeg", ignoreCase = true)) "jpeg" else "h264"
                        )
                        pendingParams = params
                        if (c.requestIdr && _active.value) {
                            requestKeyFrame()
                        }
                        if (!_active.value) {
                            launchConsentPrompt()
                        }
                    } else {
                        stopMirroring()
                    }
                }
            }
        }
    }

    fun launchConsentPrompt(params: MirrorParams = pendingParams) {
        pendingParams = params
        _lastError.value = null
        val intent = Intent(context, MirrorConsentActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        runCatching {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = android.app.NotificationChannel(
                    "bridgerdroid_mirror_prompt",
                    "Screen Mirroring Requests",
                    android.app.NotificationManager.IMPORTANCE_HIGH
                )
                nm.createNotificationChannel(ch)
            }
            val pi = android.app.PendingIntent.getActivity(
                context,
                1004,
                intent,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
            )
            val notif = androidx.core.app.NotificationCompat.Builder(context, "bridgerdroid_mirror_prompt")
                .setSmallIcon(io.bridgerdroid.app.R.drawable.ic_stat_bridge)
                .setContentTitle("Screen mirroring requested")
                .setContentText("Tap to approve sharing your screen with PC")
                .setPriority(androidx.core.app.NotificationCompat.PRIORITY_HIGH)
                .setCategory(androidx.core.app.NotificationCompat.CATEGORY_CALL)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .setFullScreenIntent(pi, true)
                .build()
            nm.notify(1004, notif)
        }.onFailure { err ->
            DiagnosticsLog.warn("Mirror", "Mirror prompt notification failed: ${err.message}")
        }
        runCatching { context.startActivity(intent) }
            .onFailure { err ->
                _lastError.value = "Could not open screen capture prompt: ${err.message}"
                DiagnosticsLog.warn("Mirror", _lastError.value ?: "")
            }
    }

    fun onConsentGranted(callerScope: CoroutineScope, resultCode: Int, data: Intent) {
        // Always run encoder & audio jobs on the foreground service's scope — never the dying MirrorConsentActivity scope!
        val scope = ownerScope ?: CoroutineScope(SupervisorJob() + Dispatchers.IO).also { ownerScope = it }
        // Release any prior capture resources WITHOUT stopping MirrorForegroundService (Android 14+ requires it running!)
        stopMirroring(stopFgs = false)
        val mgr = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
            ?: run {
                _lastError.value = "MediaProjectionManager unavailable"
                return
            }
        val mp = runCatching { mgr.getMediaProjection(resultCode, data) }.getOrNull() ?: run {
            _lastError.value = "Screen capture permission denied"
            return
        }
        projection = mp
        mp.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() {
                stopMirroring()
            }
        }, null)

        val p = pendingParams
        val metrics = context.resources.displayMetrics
        val srcW = metrics.widthPixels.coerceAtLeast(360)
        val srcH = metrics.heightPixels.coerceAtLeast(640)
        val maxSide = maxOf(srcW, srcH).toFloat()
        val scale = (p.maxDimension.toFloat() / maxSide).coerceAtMost(1f)
        // H.264 encoders require even dimensions
        val encW = ((srcW * scale).toInt() / 2) * 2
        val encH = ((srcH * scale).toInt() / 2) * 2
        val dpi = metrics.densityDpi

        // Zero-dependency JPEG compatibility mode for Linux WebKitGTK / macOS WKWebView runtimes without WebCodecs H.264!
        if (p.codec.equals("jpeg", ignoreCase = true)) {
            val ht = android.os.HandlerThread("BridgerMirrorJpeg").apply { start() }
            val handler = android.os.Handler(ht.looper)
            val reader = android.media.ImageReader.newInstance(encW, encH, android.graphics.PixelFormat.RGBA_8888, 2)
            jpegThread = ht
            jpegReader = reader
            _active.value = true
            _screenOffOverlay.value = p.screenOff
            val minIntervalMs = (1000L / p.maxFps.coerceIn(5, 20)).coerceAtLeast(50L)
            var lastSentMs = 0L
            val jpgOut = java.io.ByteArrayOutputStream(65536)
            reader.setOnImageAvailableListener({ ir ->
                val img = ir.acquireLatestImage() ?: return@setOnImageAvailableListener
                try {
                    val now = System.currentTimeMillis()
                    if (!_active.value || now - lastSentMs < minIntervalMs) return@setOnImageAvailableListener
                    if (!session.state.value.connected) return@setOnImageAvailableListener
                    val plane = img.planes.firstOrNull() ?: return@setOnImageAvailableListener
                    val rowStride = plane.rowStride
                    val pixelStride = plane.pixelStride
                    val rowPadding = rowStride - pixelStride * encW
                    val bmpW = encW + (if (pixelStride > 0) rowPadding / pixelStride else 0)
                    val fullBmp = android.graphics.Bitmap.createBitmap(bmpW.coerceAtLeast(encW), encH, android.graphics.Bitmap.Config.ARGB_8888)
                    val cropped: android.graphics.Bitmap
                    try {
                        fullBmp.copyPixelsFromBuffer(plane.buffer)
                        cropped = if (fullBmp.width != encW) {
                            android.graphics.Bitmap.createBitmap(fullBmp, 0, 0, encW, encH)
                        } else {
                            fullBmp
                        }
                        jpgOut.reset()
                        cropped.compress(android.graphics.Bitmap.CompressFormat.JPEG, 70, jpgOut)
                        val bytes = jpgOut.toByteArray()
                        lastSentMs = now
                        session.sendEnvelope(scope) {
                            setMirrorVideo(
                                MirrorVideoFrame.newBuilder()
                                    .setPtsUs(now * 1000L)
                                    .setIsKeyframe(true)
                                    .setIsConfig(false)
                                    .setWidth(encW)
                                    .setHeight(encH)
                                    .setNalData(ByteString.copyFrom(bytes))
                            )
                        }
                        if (cropped !== fullBmp) cropped.recycle()
                    } finally {
                        fullBmp.recycle()
                    }
                } catch (_: Throwable) {
                } finally {
                    runCatching { img.close() }
                }
            }, handler)
            virtualDisplay = mp.createVirtualDisplay(
                "BridgerDroidMirror",
                encW,
                encH,
                dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                handler
            )
            DiagnosticsLog.info("Mirror", "Streaming compatibility JPEG screen (${encW}x${encH})")
            if (p.forwardAudio && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startPhoneAudioCapture(scope, mp)
            }
            return
        }

        val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, encW, encH).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline)
            setInteger(MediaFormat.KEY_BIT_RATE, p.bitrateBps)
            setInteger(MediaFormat.KEY_FRAME_RATE, p.maxFps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR)
            setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000L)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
            }
        }

        fun createConfiguredEncoder(fmt: MediaFormat): MediaCodec {
            val c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
            return try {
                c.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                c
            } catch (t: Throwable) {
                runCatching { c.release() }
                throw t
            }
        }

        val enc = runCatching {
            createConfiguredEncoder(format)
        }.recoverCatching {
            // Fallback to VBR if hardware encoder rejects CBR or Baseline+LowLatency combination
            val vbrFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, encW, encH).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, p.bitrateBps)
                setInteger(MediaFormat.KEY_FRAME_RATE, p.maxFps)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_VBR)
                setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000L)
            }
            createConfiguredEncoder(vbrFmt)
        }.recoverCatching {
            val safeFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, encW, encH).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, p.bitrateBps)
                setInteger(MediaFormat.KEY_FRAME_RATE, p.maxFps)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }
            createConfiguredEncoder(safeFmt)
        }.getOrElse { err ->
            _lastError.value = "H.264 encoder failed: ${err.message}"
            DiagnosticsLog.warn("Mirror", _lastError.value ?: "")
            stopMirroring()
            return
        }

        val surface = enc.createInputSurface()
        codec = enc
        inputSurface = surface
        enc.start()

        virtualDisplay = mp.createVirtualDisplay(
            "BridgerDroidMirror",
            encW,
            encH,
            dpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            surface,
            null,
            null
        )

        _active.value = true
        _screenOffOverlay.value = p.screenOff
        DiagnosticsLog.info("Mirror", "Streaming H.264 screen (${encW}x${encH}@${p.maxFps}fps, ${(p.bitrateBps / 1_000_000f)} Mbps)")

        encodeJob = scope.launch(Dispatchers.IO) {
            val info = MediaCodec.BufferInfo()
            try {
                while (isActive && _active.value) {
                    val outIdx = enc.dequeueOutputBuffer(info, 25_000L)
                    if (outIdx >= 0) {
                        val buf = enc.getOutputBuffer(outIdx)
                        if (buf != null && info.size > 0) {
                            buf.position(info.offset)
                            buf.limit(info.offset + info.size)
                            val bytes = ByteArray(info.size)
                            buf.get(bytes)
                            val isConfig = (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
                            val isKey = (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0
                            if (isConfig) {
                                cachedConfigNal = bytes.copyOf()
                            }
                            if (session.state.value.connected) {
                                val mustSend = isConfig || isKey
                                val cfgSnap = cachedConfigNal
                                val payloadBytes = if (isKey && cfgSnap != null) {
                                    cfgSnap + bytes
                                } else {
                                    bytes
                                }
                                if (mustSend || sendingFrame.compareAndSet(false, true)) {
                                    try {
                                        session.sendEnvelope(scope) {
                                            setMirrorVideo(
                                                MirrorVideoFrame.newBuilder()
                                                    .setPtsUs(info.presentationTimeUs)
                                                    .setIsKeyframe(isKey)
                                                    .setIsConfig(isConfig)
                                                    .setWidth(encW)
                                                    .setHeight(encH)
                                                    .setNalData(ByteString.copyFrom(payloadBytes))
                                            )
                                        }
                                    } finally {
                                        if (!mustSend) sendingFrame.set(false)
                                    }
                                }
                            }
                        }
                        enc.releaseOutputBuffer(outIdx, false)
                    }
                }
            } catch (e: Exception) {
                if (_active.value) {
                    DiagnosticsLog.warn("Mirror", "Encoder loop ended: ${e.message}")
                }
            }
        }

        if (p.forwardAudio && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startPhoneAudioCapture(scope, mp)
        }
    }

    @SuppressLint("MissingPermission")
    private fun startPhoneAudioCapture(scope: CoroutineScope, mp: MediaProjection) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        if (androidx.core.content.ContextCompat.checkSelfPermission(
                context,
                android.Manifest.permission.RECORD_AUDIO
            ) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            DiagnosticsLog.warn("Mirror", "Skipping phone audio capture — RECORD_AUDIO not granted")
            return
        }
        val sr = 48000
        val minBuf = AudioRecord.getMinBufferSize(
            sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) return

        val cfg = runCatching {
            AudioPlaybackCaptureConfiguration.Builder(mp)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
                .addMatchingUsage(AudioAttributes.USAGE_GAME)
                .build()
        }.getOrNull() ?: return

        val fmt = AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(sr)
            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
            .build()

        val recorder = runCatching {
            AudioRecord.Builder()
                .setAudioFormat(fmt)
                .setBufferSizeInBytes(maxOf(minBuf * 2, 3840))
                .setAudioPlaybackCaptureConfig(cfg)
                .build()
        }.getOrNull() ?: return

        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
            recorder.release()
            return
        }

        audioJob = scope.launch(Dispatchers.IO) {
            val chunk = ByteArray(1920)
            try {
                recorder.startRecording()
                while (isActive && _active.value) {
                    val read = recorder.read(chunk, 0, chunk.size)
                    if (read > 0 && session.state.value.connected) {
                        val s = audioSeq++
                        session.sendEnvelope(scope) {
                            setAudioPacket(
                                AudioStreamPacket.newBuilder()
                                    .setDirection(AudioStreamDirection.AUDIO_PHONE_SYS_TO_PC)
                                    .setSeq(s)
                                    .setOpusFrame(ByteString.copyFrom(chunk, 0, read))
                            )
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                runCatching { recorder.stop() }
                runCatching { recorder.release() }
            }
        }
    }

    fun requestKeyFrame() {
        runCatching {
            val b = Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) }
            codec?.setParameters(b)
        }
    }

    fun dismissScreenOffOverlay() {
        _screenOffOverlay.value = false
    }

    fun stopMirroring(stopFgs: Boolean = true) {
        _active.value = false
        _screenOffOverlay.value = false
        cachedConfigNal = null
        sendingFrame.set(false)
        val oldEnc = encodeJob; encodeJob = null; oldEnc?.cancel()
        val oldAud = audioJob; audioJob = null; oldAud?.cancel()
        runCatching { virtualDisplay?.release() }; virtualDisplay = null
        runCatching { jpegReader?.close() }; jpegReader = null
        runCatching { jpegThread?.quitSafely() }; jpegThread = null
        // Wait briefly for encodeJob to exit dequeueOutputBuffer before stopping/releasing MediaCodec!
        if (oldEnc != null && !android.os.Looper.getMainLooper().isCurrentThread) {
            runCatching { kotlinx.coroutines.runBlocking { kotlinx.coroutines.withTimeoutOrNull(250L) { oldEnc.join() } } }
        }
        runCatching { codec?.stop() }
        runCatching { codec?.release() }; codec = null
        runCatching { inputSurface?.release() }; inputSurface = null
        runCatching { projection?.stop() }; projection = null
        if (stopFgs) {
            runCatching { io.bridgerdroid.app.service.MirrorForegroundService.stop(context) }
        }
    }

    fun stopAll() {
        inboundJob?.cancel()
        inboundJob = null
        stopMirroring()
    }
}
