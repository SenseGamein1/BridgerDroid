package io.bridgerdroid.app.modules

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.ImageFormat
import android.graphics.Paint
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
import kotlinx.coroutines.flow.collect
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

    private val _zoomRatio = MutableStateFlow(1.0f)
    val zoomRatio: StateFlow<Float> = _zoomRatio.asStateFlow()

    private val _filter = MutableStateFlow("none")
    val filter: StateFlow<String> = _filter.asStateFlow()

    private val _lens = MutableStateFlow("front")
    val lens: StateFlow<String> = _lens.asStateFlow()

    private val _torch = MutableStateFlow(false)
    val torch: StateFlow<Boolean> = _torch.asStateFlow()

    private var activeScopeRef: CoroutineScope? = null
    private var activeWidth: Int = 640
    private var activeHeight: Int = 480
    private var activeFps: Int = 20
    private var lastAppliedZoom: Float = 1.0f
    @Volatile private var lastCamStatePushMs: Long = 0L
    private var filterDstBmp: Bitmap? = null
    private var filterCanvas: Canvas? = null
    private val filterPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val filterOut = ByteArrayOutputStream(128 * 1024)

    private var sensorActiveArray: Rect? = null
    private var activeSurface: android.view.Surface? = null
    private var activeFacing: Int = CameraCharacteristics.LENS_FACING_FRONT
    private var activeTorch: Boolean = false
    private var maxZoomRatio: Float = 4.0f

    private val lock = Any()
    private var inboundJob: Job? = null
    private var bgThread: HandlerThread? = null
    private var bgHandler: Handler? = null
    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var imageReader: ImageReader? = null
    @Volatile private var lastSendMs = 0L
    @Volatile private var targetIntervalMs = 66L // ~15 fps default JPEG relay
    @Volatile private var adaptiveQuality = 58
    @Volatile private var sessionToken = 0L
    private val encodingFrame = java.util.concurrent.atomic.AtomicBoolean(false)
    private var nv21Buf = ByteArray(0)
    private var chromaRowBuf = ByteArray(0)
    private val jpegOut = ByteArrayOutputStream(128 * 1024)

    private fun pushCameraStateToPc(scope: CoroutineScope? = activeScopeRef) {
        val sc = scope ?: return
        if (!session.state.value.connected) return
        val body = org.json.JSONObject()
            .put("active", _active.value)
            .put("lens", _lens.value)
            .put("width", activeWidth)
            .put("height", activeHeight)
            .put("fps", activeFps)
            .put("torch", _torch.value)
            .put("zoom", _zoomRatio.value.toDouble())
            .put("filter", _filter.value)
            .toString()
        session.sendEnvelope(sc) {
            setLinkNotice(
                io.bridgerdroid.app.proto.LinkNotice.newBuilder()
                    .setKind("camera_state")
                    .setBody(body)
            )
        }
    }

    fun startListener(scope: CoroutineScope) {
        activeScopeRef = scope
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collect { env ->
                if (env.hasCameraControl()) {
                    val c = env.cameraControl
                    if (c.start) {
                        val reqLens = c.lens.ifBlank { "front" }.lowercase()
                        val reqW = if (c.width in 320..1920) c.width else 640
                        val reqH = if (c.height in 240..1080) c.height else 480
                        val reqFps = c.fps.coerceIn(5, 30)
                        val reqZoom = if (c.zoomRatio >= 1.0f) c.zoomRatio.coerceIn(1.0f, 5.0f) else 1.0f
                        val reqFilter = c.filter.ifBlank { "none" }.lowercase()
                        val reqTorch = c.torch

                        activeFps = reqFps
                        targetIntervalMs = (1000L / reqFps)
                        _filter.value = reqFilter
                        // Live in-place update when lens & resolution haven't changed (ZERO camera restart lag!)
                        if (_active.value && reqLens == _lens.value && reqW == activeWidth && reqH == activeHeight) {
                            val torchChanged = reqTorch != activeTorch
                            activeTorch = reqTorch
                            _torch.value = reqTorch
                            if (abs(reqZoom - lastAppliedZoom) >= 0.02f || torchChanged) {
                                setZoom(reqZoom, notifyPc = false)
                            }
                        } else {
                            _zoomRatio.value = reqZoom
                            _lens.value = reqLens
                            _torch.value = reqTorch
                            startStreaming(
                                scope = scope,
                                lens = reqLens,
                                width = reqW,
                                height = reqH,
                                torch = reqTorch
                            )
                        }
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

        val chars = runCatching { mgr.getCameraCharacteristics(camId) }.getOrNull()
        sensorActiveArray = chars?.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE)
        maxZoomRatio = (chars?.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM) ?: 4.0f).coerceIn(1.0f, 8.0f)
        activeScopeRef = scope
        activeFacing = wantedFacing
        activeTorch = torch
        _torch.value = torch
        _lens.value = lens.lowercase()
        activeWidth = width
        activeHeight = height
        val chosenSize = runCatching {
            val map = chars?.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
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
            val now = System.currentTimeMillis()
            if (now - lastSendMs < targetIntervalMs || !encodingFrame.compareAndSet(false, true)) {
                runCatching { img.close() }
                return@setOnImageAvailableListener
            }
            try {
                lastSendMs = now
                val t0 = System.currentTimeMillis()
                val jpeg = yuv420888ToJpeg(img, adaptiveQuality) ?: return@setOnImageAvailableListener
                val encMs = System.currentTimeMillis() - t0
                adaptiveQuality = when {
                    encMs > 45L -> (adaptiveQuality - 4).coerceAtLeast(38)
                    encMs < 22L -> (adaptiveQuality + 2).coerceAtMost(68)
                    else -> adaptiveQuality
                }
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
                encodingFrame.set(false)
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
                                    activeSurface = surface
                                    applyRepeatingRequest(device, sessionCam, surface, handler)
                                    _active.value = true
                                    pushCameraStateToPc(scope)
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

    fun setZoom(zoom: Float, notifyPc: Boolean = true) {
        val clamped = zoom.coerceIn(1.0f, maxZoomRatio.coerceAtMost(5.0f))
        _zoomRatio.value = clamped
        lastAppliedZoom = clamped
        if (notifyPc) {
            val now = System.currentTimeMillis()
            if (now - lastCamStatePushMs >= 75L) {
                lastCamStatePushMs = now
                pushCameraStateToPc()
            }
        }
        val dev = cameraDevice ?: return
        val sess = captureSession ?: return
        val surf = activeSurface ?: return
        val h = bgHandler ?: return
        runCatching { applyRepeatingRequest(dev, sess, surf, h) }
    }

    fun setFilter(name: String, notifyPc: Boolean = true) {
        _filter.value = name.lowercase().ifBlank { "none" }
        if (notifyPc) pushCameraStateToPc()
    }

    fun setTorch(enabled: Boolean, notifyPc: Boolean = true) {
        activeTorch = enabled
        _torch.value = enabled
        if (notifyPc) pushCameraStateToPc()
        val dev = cameraDevice ?: return
        val sess = captureSession ?: return
        val surf = activeSurface ?: return
        val h = bgHandler ?: return
        runCatching { applyRepeatingRequest(dev, sess, surf, h) }
    }

    private fun applyRepeatingRequest(
        device: CameraDevice,
        sessionCam: CameraCaptureSession,
        surface: android.view.Surface,
        handler: Handler
    ) {
        val builder = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
            addTarget(surface)
            set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
            if (activeTorch && activeFacing == CameraCharacteristics.LENS_FACING_BACK) {
                set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_TORCH)
            }
            val z = _zoomRatio.value.coerceIn(1.0f, maxZoomRatio)
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
                set(CaptureRequest.CONTROL_ZOOM_RATIO, z)
            } else {
                sensorActiveArray?.let { active ->
                    val cropW = (active.width() / z).toInt().coerceAtLeast(1)
                    val cropH = (active.height() / z).toInt().coerceAtLeast(1)
                    val left = active.left + (active.width() - cropW) / 2
                    val top = active.top + (active.height() - cropH) / 2
                    set(CaptureRequest.SCALER_CROP_REGION, Rect(left, top, left + cropW, top + cropH))
                }
            }
        }
        sessionCam.setRepeatingRequest(builder.build(), null, handler)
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
        val wasActive = _active.value
        _active.value = false
        runCatching { oldSession?.stopRepeating() }
        runCatching { oldSession?.close() }
        runCatching { oldDevice?.close() }
        runCatching { oldReader?.close() }
        runCatching {
            oldThread?.quitSafely()
            oldThread?.join(250L)
        }
        filterDstBmp?.recycle()
        filterDstBmp = null
        filterCanvas = null
        if (wasActive) pushCameraStateToPc()
    }

    fun stopAll() {
        inboundJob?.cancel()
        inboundJob = null
        stopStreaming()
    }

    private fun pickBestYuvSize(map: StreamConfigurationMap?, targetW: Int, targetH: Int): Size? {
        val sizes = map?.getOutputSizes(ImageFormat.YUV_420_888) ?: return null
        val targetLong = maxOf(targetW, targetH)
        val targetShort = minOf(targetW, targetH)
        val targetArea = targetW.toLong() * targetH.toLong()
        return sizes
            .filter { maxOf(it.width, it.height) in 320..1920 && minOf(it.width, it.height) in 240..1080 }
            .minByOrNull { s ->
                val longDiff = abs(maxOf(s.width, s.height) - targetLong).toLong()
                val shortDiff = abs(minOf(s.width, s.height) - targetShort).toLong()
                abs(s.width.toLong() * s.height.toLong() - targetArea) + (longDiff + shortDiff) * 200L
            }
            ?: sizes.minByOrNull { abs(it.width.toLong() * it.height.toLong() - targetArea) }
    }

    /**
     * Proper stride- & pixelStride-aware YUV_420_888 -> NV21 -> JPEG conversion.
     * Prevents BufferOverflow / scrambled green frames on Samsung Exynos/Snapdragon devices.
     */
    private fun yuv420888ToJpeg(image: Image, quality: Int): ByteArray? = runCatching {
        val w = image.width
        val h = image.height
        val needed = w * h + (w * h / 2)
        if (nv21Buf.size != needed) nv21Buf = ByteArray(needed)
        val nv21 = nv21Buf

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

        // Fast bulk row copy for semi-planar NV21 buffers (10x faster on Samsung/Qualcomm!)
        // When V buffer directly leads U by 1 byte, we can bulk copy each row; copy final U byte safely.
        if (vPixStride == 2 && uPixStride == 2 && vRowStride == uRowStride && w % 2 == 0) {
            if (chromaRowBuf.size < vRowStride) chromaRowBuf = ByteArray(vRowStride)
            val rowBuf = chromaRowBuf
            for (row in 0 until chromaH) {
                val vStart = row * vRowStride
                val uStart = row * uRowStride
                val copyLen = minOf(w, vBuf.limit() - vStart)
                if (copyLen > 0) {
                    vBuf.position(vStart)
                    vBuf.get(rowBuf, 0, copyLen)
                    val dstLen = minOf(copyLen, nv21.size - outPos)
                    if (dstLen > 0) System.arraycopy(rowBuf, 0, nv21, outPos, dstLen)
                    if (copyLen < w && outPos + w - 1 < nv21.size) {
                        val lastUIdx = uStart + w - 2
                        nv21[outPos + w - 1] = if (lastUIdx in 0 until uBuf.limit()) uBuf.get(lastUIdx) else 128.toByte()
                    }
                    outPos += w
                }
            }
        } else {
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
        }

        jpegOut.reset()
        YuvImage(nv21, ImageFormat.NV21, w, h, null)
            .compressToJpeg(Rect(0, 0, w, h), quality.coerceIn(30, 92), jpegOut)
        val rawJpeg = jpegOut.toByteArray()
        val f = _filter.value
        if (f == "none" || f.isBlank()) rawJpeg else applyColorFilter(rawJpeg, f, quality)
    }.getOrNull()

    private fun applyColorFilter(jpeg: ByteArray, filter: String, quality: Int): ByteArray {
        val cm = ColorMatrix()
        when (filter) {
            "bw" -> cm.setSaturation(0f)
            "vivid" -> cm.setSaturation(1.55f)
            "warm" -> cm.set(
                floatArrayOf(
                    1.12f, 0f, 0f, 0f, 8f,
                    0f, 1.02f, 0f, 0f, 0f,
                    0f, 0f, 0.88f, 0f, -6f,
                    0f, 0f, 0f, 1f, 0f
                )
            )
            "cool" -> cm.set(
                floatArrayOf(
                    0.90f, 0f, 0f, 0f, -4f,
                    0f, 1.02f, 0f, 0f, 0f,
                    0f, 0f, 1.15f, 0f, 8f,
                    0f, 0f, 0f, 1f, 0f
                )
            )
            "cinema" -> cm.set(
                floatArrayOf(
                    1.08f, 0.04f, 0f, 0f, -6f,
                    0f, 1.0f, 0.02f, 0f, -4f,
                    0f, 0.04f, 1.06f, 0f, 2f,
                    0f, 0f, 0f, 1f, 0f
                )
            )
            else -> return jpeg
        }
        val src = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size) ?: return jpeg
        val dst = filterDstBmp?.takeIf { !it.isRecycled && it.width == src.width && it.height == src.height }
            ?: Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888).also {
                filterDstBmp?.recycle()
                filterDstBmp = it
                filterCanvas = Canvas(it)
            }
        val cv = filterCanvas ?: Canvas(dst).also { filterCanvas = it }
        filterPaint.colorFilter = ColorMatrixColorFilter(cm)
        cv.drawBitmap(src, 0f, 0f, filterPaint)
        src.recycle()
        filterOut.reset()
        dst.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(35, 92), filterOut)
        return filterOut.toByteArray()
    }
}
