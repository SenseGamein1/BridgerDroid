package io.bridgerdroid.app.modules

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.params.StreamConfigurationMap
import android.media.Image
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Size
import androidx.core.content.ContextCompat
import com.google.protobuf.ByteString
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.CameraVideoFrame
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream
import kotlin.math.abs

class CameraStreamModule(
    private val context: Context,
    private val session: SessionClient
) {
    private val _active = MutableStateFlow(false)
    val active: StateFlow<Boolean> = _active.asStateFlow()

    private val _lastError = MutableStateFlow<String?>(null)
    val lastError: StateFlow<String?> = _lastError.asStateFlow()

    private val lock = Any()
    private var inboundJob: Job? = null
    private var bgThread: HandlerThread? = null
    private var bgHandler: Handler? = null
    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var imageReader: ImageReader? = null
    @Volatile private var lastSendMs = 0L
    @Volatile private var targetIntervalMs = 66L // ~15 fps default JPEG relay
    @Volatile private var sessionToken = 0L

    fun startListener(scope: CoroutineScope) {
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collectLatest { env ->
                if (env.hasCameraControl()) {
                    val c = env.cameraControl
                    if (c.start) {
                        val fps = c.fps.coerceIn(5, 30)
                        targetIntervalMs = (1000L / fps)
                        startStreaming(
                            scope = scope,
                            lens = c.lens.ifBlank { "front" },
                            width = if (c.width in 320..1280) c.width else 640,
                            height = if (c.height in 240..720) c.height else 480,
                            torch = c.torch
                        )
                    } else {
                        stopStreaming()
                    }
                }
            }
        }
    }

    @SuppressLint("MissingPermission")
    fun startStreaming(
        scope: CoroutineScope,
        lens: String = "front",
        width: Int = 640,
        height: Int = 480,
        torch: Boolean = false
    ) {
        stopStreaming()
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED
        ) {
            val msg = "Camera permission not granted — grant Camera in More → Health."
            _lastError.value = msg
            DiagnosticsLog.warn("VCam", msg)
            return
        }

        val mgr = runCatching {
            context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        }.getOrNull() ?: run {
            _lastError.value = "CameraManager unavailable on this device."
            return
        }

        val wantFront = lens.lowercase() == "front"
        val wantUltra = lens.lowercase() == "ultrawide"
        val wantedFacing = if (wantFront) {
            CameraCharacteristics.LENS_FACING_FRONT
        } else {
            CameraCharacteristics.LENS_FACING_BACK
        }
        val camId = runCatching {
            val candidates = mgr.cameraIdList.filter { id ->
                mgr.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == wantedFacing
            }
            if (wantUltra && candidates.size > 1) {
                // Pick widest-angle rear lens (smallest focal length)
                candidates.minByOrNull { id ->
                    mgr.getCameraCharacteristics(id)
                        .get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)
                        ?.minOrNull() ?: Float.MAX_VALUE
                }
            } else {
                candidates.firstOrNull()
            } ?: mgr.cameraIdList.firstOrNull()
        }.getOrNull()

        if (camId == null) {
            val msg = "No usable camera found for lens '$lens'."
            _lastError.value = msg
            DiagnosticsLog.warn("VCam", msg)
            return
        }

        val chosenSize = runCatching {
            val map = mgr.getCameraCharacteristics(camId)
                .get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
            pickBestYuvSize(map, width, height)
        }.getOrNull() ?: Size(640, 480)

        val myToken = synchronized(lock) {
            sessionToken += 1
            sessionToken
        }
        _lastError.value = null

        val thread = HandlerThread("BridgerVCam").also { it.start() }
        val handler = Handler(thread.looper)
        val reader = runCatching {
            ImageReader.newInstance(chosenSize.width, chosenSize.height, ImageFormat.YUV_420_888, 2)
        }.getOrElse { err ->
            runCatching { thread.quitSafely() }
            val msg = "Failed to allocate camera buffer: ${err.message}"
            _lastError.value = msg
            DiagnosticsLog.warn("VCam", msg)
            return
        }

        synchronized(lock) {
            bgThread = thread
            bgHandler = handler
            imageReader = reader
        }

        reader.setOnImageAvailableListener({ r ->
            if (sessionToken != myToken) return@setOnImageAvailableListener
            val img = runCatching { r.acquireLatestImage() }.getOrNull() ?: return@setOnImageAvailableListener
            try {
                val now = System.currentTimeMillis()
                if (now - lastSendMs < targetIntervalMs) return@setOnImageAvailableListener
                lastSendMs = now
                val jpeg = yuv420888ToJpeg(img, 70) ?: return@setOnImageAvailableListener
                if (session.state.value.connected) {
                    session.sendEnvelope(scope) {
                        setCameraVideo(
                            CameraVideoFrame.newBuilder()
                                .setPtsUs(now * 1000L)
                                .setIsKeyframe(true)
                                .setIsConfig(false)
                                .setWidth(img.width)
                                .setHeight(img.height)
                                .setNalData(ByteString.copyFrom(jpeg))
                        )
                    }
                }
            } catch (t: Throwable) {
                DiagnosticsLog.warn("VCam", "Frame encode error: ${t.message}")
            } finally {
                runCatching { img.close() }
            }
        }, handler)

        runCatching {
            mgr.openCamera(camId, object : CameraDevice.StateCallback() {
                override fun onOpened(device: CameraDevice) {
                    val surface = synchronized(lock) {
                        if (sessionToken != myToken || imageReader == null) {
                            runCatching { device.close() }
                            return
                        }
                        cameraDevice = device
                        imageReader?.surface
                    } ?: return

                    runCatching {
                        @Suppress("DEPRECATION")
                        device.createCaptureSession(listOf(surface), object : CameraCaptureSession.StateCallback() {
                            override fun onConfigured(sessionCam: CameraCaptureSession) {
                                synchronized(lock) {
                                    if (sessionToken != myToken || cameraDevice == null) {
                                        runCatching { sessionCam.close() }
                                        return
                                    }
                                    captureSession = sessionCam
                                }
                                runCatching {
                                    val req = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                                        addTarget(surface)
                                        set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
                                        if (torch && wantedFacing == CameraCharacteristics.LENS_FACING_BACK) {
                                            set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_TORCH)
                                        }
                                    }.build()
                                    sessionCam.setRepeatingRequest(req, null, handler)
                                    _active.value = true
                                    DiagnosticsLog.info(
                                        "VCam",
                                        "Streaming $lens camera (${chosenSize.width}x${chosenSize.height}) -> PC"
                                    )
                                }.onFailure { e ->
                                    val msg = "Camera preview start failed: ${e.message}"
                                    _lastError.value = msg
                                    DiagnosticsLog.warn("VCam", msg)
                                    stopStreaming()
                                }
                            }

                            override fun onConfigureFailed(sessionCam: CameraCaptureSession) {
                                val msg = "Camera2 capture session configure failed"
                                _lastError.value = msg
                                DiagnosticsLog.warn("VCam", msg)
                                stopStreaming()
                            }
                        }, handler)
                    }.onFailure { e ->
                        val msg = "createCaptureSession failed: ${e.message}"
                        _lastError.value = msg
                        DiagnosticsLog.warn("VCam", msg)
                        stopStreaming()
                    }
                }

                override fun onDisconnected(device: CameraDevice) {
                    runCatching { device.close() }
                    if (sessionToken == myToken) stopStreaming()
                }

                override fun onError(device: CameraDevice, error: Int) {
                    val msg = "Camera2 hardware error ($error)"
                    _lastError.value = msg
                    DiagnosticsLog.warn("VCam", msg)
                    runCatching { device.close() }
                    if (sessionToken == myToken) stopStreaming()
                }
            }, handler)
        }.onFailure { err ->
            val msg = "Could not open camera (permission or busy): ${err.message}"
            _lastError.value = msg
            DiagnosticsLog.warn("VCam", msg)
            stopStreaming()
        }
    }

    fun stopStreaming() {
        val oldSession: CameraCaptureSession?
        val oldDevice: CameraDevice?
        val oldReader: ImageReader?
        val oldThread: HandlerThread?
        synchronized(lock) {
            sessionToken += 1
            oldSession = captureSession
            oldDevice = cameraDevice
            oldReader = imageReader
            oldThread = bgThread
            captureSession = null
            cameraDevice = null
            imageReader = null
            bgThread = null
            bgHandler = null
        }
        _active.value = false
        runCatching { oldSession?.stopRepeating() }
        runCatching { oldSession?.close() }
        runCatching { oldDevice?.close() }
        runCatching { oldReader?.close() }
        runCatching { oldThread?.quitSafely() }
    }

    fun stopAll() {
        inboundJob?.cancel()
        inboundJob = null
        stopStreaming()
    }

    private fun pickBestYuvSize(map: StreamConfigurationMap?, targetW: Int, targetH: Int): Size? {
        val sizes = map?.getOutputSizes(ImageFormat.YUV_420_888) ?: return null
        val targetArea = targetW.toLong() * targetH.toLong()
        return sizes
            .filter { it.width in 320..1280 && it.height in 240..720 }
            .minByOrNull { abs(it.width.toLong() * it.height.toLong() - targetArea) }
            ?: sizes.minByOrNull { abs(it.width.toLong() * it.height.toLong() - targetArea) }
    }

    /**
     * Proper stride- & pixelStride-aware YUV_420_888 -> NV21 -> JPEG conversion.
     * Prevents BufferOverflow / scrambled green frames on Samsung Exynos/Snapdragon devices.
     */
    private fun yuv420888ToJpeg(image: Image, quality: Int): ByteArray? = runCatching {
        val w = image.width
        val h = image.height
        val nv21 = ByteArray(w * h + (w * h / 2))

        val yPlane = image.planes[0]
        val uPlane = image.planes[1]
        val vPlane = image.planes[2]

        val yBuf = yPlane.buffer.duplicate().apply { rewind() }
        val uBuf = uPlane.buffer.duplicate().apply { rewind() }
        val vBuf = vPlane.buffer.duplicate().apply { rewind() }

        val yRowStride = yPlane.rowStride
        val yPixStride = yPlane.pixelStride
        var outPos = 0
        if (yPixStride == 1 && yRowStride == w) {
            val len = minOf(w * h, yBuf.remaining())
            yBuf.get(nv21, 0, len)
            outPos = w * h
        } else {
            for (row in 0 until h) {
                val rowStart = row * yRowStride
                for (col in 0 until w) {
                    val idx = rowStart + col * yPixStride
                    if (idx < yBuf.limit()) {
                        nv21[outPos++] = yBuf.get(idx)
                    } else {
                        outPos++
                    }
                }
            }
        }

        val chromaH = h / 2
        val chromaW = w / 2
        val uRowStride = uPlane.rowStride
        val vRowStride = vPlane.rowStride
        val uPixStride = uPlane.pixelStride
        val vPixStride = vPlane.pixelStride

        for (row in 0 until chromaH) {
            val vRowStart = row * vRowStride
            val uRowStart = row * uRowStride
            for (col in 0 until chromaW) {
                val vIdx = vRowStart + col * vPixStride
                val uIdx = uRowStart + col * uPixStride
                if (outPos + 1 < nv21.size) {
                    nv21[outPos++] = if (vIdx < vBuf.limit()) vBuf.get(vIdx) else 128.toByte()
                    nv21[outPos++] = if (uIdx < uBuf.limit()) uBuf.get(uIdx) else 128.toByte()
                }
            }
        }

        val out = ByteArrayOutputStream(w * h / 4)
        YuvImage(nv21, ImageFormat.NV21, w, h, null)
            .compressToJpeg(Rect(0, 0, w, h), quality.coerceIn(30, 92), out)
        out.toByteArray()
    }.getOrNull()
}
