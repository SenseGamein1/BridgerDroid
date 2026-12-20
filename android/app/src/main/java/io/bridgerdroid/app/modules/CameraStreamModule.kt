package io.bridgerdroid.app.modules

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.Image
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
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

class CameraStreamModule(
    private val context: Context,
    private val session: SessionClient
) {
    private val _active = MutableStateFlow(false)
    val active: StateFlow<Boolean> = _active.asStateFlow()

    private var inboundJob: Job? = null
    private var bgThread: HandlerThread? = null
    private var bgHandler: Handler? = null
    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var imageReader: ImageReader? = null
    @Volatile private var lastSendMs = 0L
    @Volatile private var targetIntervalMs = 66L // ~15 fps default JPEG relay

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
        val mgr = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val wantedFacing = if (lens.lowercase() == "front") {
            CameraCharacteristics.LENS_FACING_FRONT
        } else {
            CameraCharacteristics.LENS_FACING_BACK
        }
        val camId = mgr.cameraIdList.firstOrNull { id ->
            mgr.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == wantedFacing
        } ?: mgr.cameraIdList.firstOrNull() ?: return

        val thread = HandlerThread("BridgerVCam").also { it.start() }
        val handler = Handler(thread.looper)
        bgThread = thread
        bgHandler = handler

        val reader = ImageReader.newInstance(width, height, ImageFormat.YUV_420_888, 2)
        reader.setOnImageAvailableListener({ r ->
            val img = r.acquireLatestImage() ?: return@setOnImageAvailableListener
            try {
                val now = System.currentTimeMillis()
                if (now - lastSendMs < targetIntervalMs) return@setOnImageAvailableListener
                lastSendMs = now
                val jpeg = yuv420ToJpeg(img, 68) ?: return@setOnImageAvailableListener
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
            } finally {
                img.close()
            }
        }, handler)
        imageReader = reader

        runCatching {
            mgr.openCamera(camId, object : CameraDevice.StateCallback() {
                override fun onOpened(device: CameraDevice) {
                    cameraDevice = device
                    val surface = reader.surface
                    @Suppress("DEPRECATION")
                    device.createCaptureSession(listOf(surface), object : CameraCaptureSession.StateCallback() {
                        override fun onConfigured(sessionCam: CameraCaptureSession) {
                            captureSession = sessionCam
                            val req = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                                addTarget(surface)
                                set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
                                if (torch && wantedFacing == CameraCharacteristics.LENS_FACING_BACK) {
                                    set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_TORCH)
                                }
                            }.build()
                            sessionCam.setRepeatingRequest(req, null, handler)
                            _active.value = true
                            DiagnosticsLog.info("VCam", "Streaming $lens camera (${width}x${height}) -> PC")
                        }
                        override fun onConfigureFailed(sessionCam: CameraCaptureSession) {
                            DiagnosticsLog.warn("VCam", "Camera2 capture session failed")
                            stopStreaming()
                        }
                    }, handler)
                }
                override fun onDisconnected(device: CameraDevice) { stopStreaming() }
                override fun onError(device: CameraDevice, error: Int) {
                    DiagnosticsLog.warn("VCam", "Camera2 error $error")
                    stopStreaming()
                }
            }, handler)
        }.onFailure { err ->
            DiagnosticsLog.warn("VCam", "Camera permission required or camera busy: ${err.message}")
            stopStreaming()
        }
    }

    fun stopStreaming() {
        _active.value = false
        runCatching { captureSession?.close() }
        captureSession = null
        runCatching { cameraDevice?.close() }
        cameraDevice = null
        runCatching { imageReader?.close() }
        imageReader = null
        runCatching { bgThread?.quitSafely() }
        bgThread = null
        bgHandler = null
    }

    fun stopAll() {
        inboundJob?.cancel()
        inboundJob = null
        stopStreaming()
    }

    private fun yuv420ToJpeg(image: Image, quality: Int): ByteArray? = runCatching {
        val w = image.width
        val h = image.height
        val yBuf = image.planes[0].buffer
        val uBuf = image.planes[1].buffer
        val vBuf = image.planes[2].buffer
        val ySize = yBuf.remaining()
        val uSize = uBuf.remaining()
        val vSize = vBuf.remaining()
        val nv21 = ByteArray(ySize + uSize + vSize)
        yBuf.get(nv21, 0, ySize)
        vBuf.get(nv21, ySize, vSize)
        uBuf.get(nv21, ySize + vSize, uSize)
        val out = ByteArrayOutputStream()
        YuvImage(nv21, ImageFormat.NV21, w, h, null).compressToJpeg(Rect(0, 0, w, h), quality, out)
        out.toByteArray()
    }.getOrNull()
}
