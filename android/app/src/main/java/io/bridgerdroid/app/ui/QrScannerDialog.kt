package io.bridgerdroid.app.ui

import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Size
import android.view.MotionEvent
import android.view.ViewGroup
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@Composable
fun QrScannerDialog(
    onQrScanned: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val executor = remember { Executors.newSingleThreadExecutor() }
    val handled = remember { AtomicBoolean(false) }
    var cameraRef by remember { mutableStateOf<Camera?>(null) }
    var torchOn by remember { mutableStateOf(false) }
    var scanError by remember { mutableStateOf<String?>(null) }
    var showPaste by remember { mutableStateOf(false) }
    var pastedUri by remember { mutableStateOf("") }

    val galleryPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia()
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        runCatching {
            val decoded = decodeQrFromUri(context, uri)
            if (decoded != null && isPairingUri(decoded)) {
                if (handled.compareAndSet(false, true)) onQrScanned(decoded)
            } else {
                scanError = "No BridgerDroid pairing QR found in that image."
            }
        }.onFailure {
            scanError = "Could not read image: ${it.message}"
        }
    }

    DisposableEffect(Unit) {
        onDispose { executor.shutdown() }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = MaterialTheme.colorScheme.surface
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    "Scan BridgerDroid Desktop QR",
                    style = MaterialTheme.typography.titleMedium
                )
                if (!showPaste) {
                    AndroidView(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(272.dp)
                            .clip(RoundedCornerShape(16.dp)),
                        factory = { ctx ->
                            val previewView = PreviewView(ctx).apply {
                                layoutParams = ViewGroup.LayoutParams(
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                    ViewGroup.LayoutParams.MATCH_PARENT
                                )
                                implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                            }
                            previewView.setOnTouchListener { v, event ->
                                if (event.action == MotionEvent.ACTION_UP) {
                                    val point = previewView.meteringPointFactory.createPoint(event.x, event.y)
                                    val action = FocusMeteringAction.Builder(point, FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE).build()
                                    cameraRef?.cameraControl?.startFocusAndMetering(action)
                                    v.performClick()
                                }
                                true
                            }
                            val future = ProcessCameraProvider.getInstance(ctx)
                            future.addListener({
                                val provider = future.get()
                                val resSel = ResolutionSelector.Builder()
                                    .setResolutionStrategy(
                                        ResolutionStrategy(
                                            Size(1280, 720),
                                            ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER
                                        )
                                    )
                                    .build()
                                val preview = Preview.Builder()
                                    .setResolutionSelector(resSel)
                                    .build()
                                    .also { it.surfaceProvider = previewView.surfaceProvider }
                                val reader = buildQrReader()
                                val analysis = ImageAnalysis.Builder()
                                    .setResolutionSelector(resSel)
                                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                                    .build()
                                    .also { imgAnalysis ->
                                        imgAnalysis.setAnalyzer(executor) { image ->
                                            try {
                                                val text = decodeQrFromImage(reader, image)
                                                if (text != null && isPairingUri(text) && handled.compareAndSet(false, true)) {
                                                    ContextCompat.getMainExecutor(context).execute {
                                                        onQrScanned(text)
                                                    }
                                                }
                                            } catch (_: Throwable) {
                                            } finally {
                                                runCatching { image.close() }
                                            }
                                        }
                                    }
                                runCatching {
                                    provider.unbindAll()
                                    cameraRef = provider.bindToLifecycle(
                                        lifecycleOwner,
                                        CameraSelector.DEFAULT_BACK_CAMERA,
                                        preview,
                                        analysis
                                    )
                                }.onFailure { err ->
                                    scanError = "Camera unavailable: ${err.message}"
                                }
                            }, ContextCompat.getMainExecutor(ctx))
                            previewView
                        }
                    )
                    Text(
                        "Tap the preview to focus. If port 53317 is busy (Smart Connect / LocalSend), Desktop auto-switches ports and updates the QR.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            modifier = Modifier.weight(1f),
                            onClick = {
                                torchOn = !torchOn
                                cameraRef?.cameraControl?.enableTorch(torchOn)
                            }
                        ) { Text(if (torchOn) "Flash Off" else "Flash", maxLines = 1) }
                        OutlinedButton(
                            modifier = Modifier.weight(1f),
                            onClick = {
                                galleryPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                            }
                        ) { Text("Scan Image", maxLines = 1) }
                    }
                } else {
                    OutlinedTextField(
                        value = pastedUri,
                        onValueChange = { pastedUri = it },
                        label = { Text("Paste pairing link (bridgerdroid://pair?...)") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        modifier = Modifier.fillMaxWidth(),
                        enabled = pastedUri.isNotBlank(),
                        onClick = {
                            val clean = pastedUri.trim()
                            if (isPairingUri(clean)) {
                                if (handled.compareAndSet(false, true)) onQrScanned(clean)
                            } else {
                                scanError = "Link must start with bridgerdroid://pair?data=..."
                            }
                        }
                    ) { Text("Pair from Link") }
                }
                scanError?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
                Spacer(modifier = Modifier.height(2.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    TextButton(onClick = { showPaste = !showPaste; scanError = null }) {
                        Text(if (showPaste) "Use Camera" else "Paste Link")
                    }
                    TextButton(onClick = onDismiss) {
                        Text("Cancel")
                    }
                }
            }
        }
    }
}

private fun isPairingUri(text: String): Boolean =
    text.startsWith("bridgerdroid://pair") || text.startsWith("birdgerdroid://pair")

private fun buildQrReader(): MultiFormatReader = MultiFormatReader().apply {
    setHints(
        mapOf(
            DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
            DecodeHintType.TRY_HARDER to true,
            DecodeHintType.CHARACTER_SET to "UTF-8",
            DecodeHintType.ALSO_INVERTED to true
        )
    )
}

private fun decodeQrFromUri(context: android.content.Context, uri: Uri): String? {
    val bmp = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) } ?: return null
    val pixels = IntArray(bmp.width * bmp.height)
    bmp.getPixels(pixels, 0, bmp.width, 0, 0, bmp.width, bmp.height)
    val source = RGBLuminanceSource(bmp.width, bmp.height, pixels)
    val reader = buildQrReader()
    return runCatching { reader.decodeWithState(BinaryBitmap(HybridBinarizer(source))).text }.getOrNull()
        ?: runCatching {
            reader.reset()
            reader.decodeWithState(BinaryBitmap(GlobalHistogramBinarizer(source))).text
        }.getOrNull()
}

private fun rotateLuminance(
    src: ByteArray,
    width: Int,
    height: Int,
    rowStride: Int,
    degrees: Int
): Triple<ByteArray, Int, Int> {
    // Compact row-strided Y plane first
    val tight = if (rowStride == width) {
        src
    } else {
        ByteArray(width * height).also { out ->
            for (y in 0 until height) {
                System.arraycopy(src, y * rowStride, out, y * width, width)
            }
        }
    }
    return when ((degrees % 360 + 360) % 360) {
        90 -> {
            val out = ByteArray(width * height)
            for (y in 0 until height) {
                for (x in 0 until width) {
                    out[x * height + (height - 1 - y)] = tight[y * width + x]
                }
            }
            Triple(out, height, width)
        }
        180 -> {
            val out = ByteArray(width * height)
            val total = width * height
            for (i in 0 until total) out[total - 1 - i] = tight[i]
            Triple(out, width, height)
        }
        270 -> {
            val out = ByteArray(width * height)
            for (y in 0 until height) {
                for (x in 0 until width) {
                    out[(width - 1 - x) * height + y] = tight[y * width + x]
                }
            }
            Triple(out, height, width)
        }
        else -> Triple(tight, width, height)
    }
}

private fun decodeQrFromImage(reader: MultiFormatReader, image: ImageProxy): String? {
    val plane = image.planes.firstOrNull() ?: return null
    val buffer = plane.buffer
    val data = ByteArray(buffer.remaining())
    buffer.get(data)
    val rot = image.imageInfo.rotationDegrees
    val (rotated, w, h) = rotateLuminance(data, image.width, image.height, plane.rowStride, rot)
    val source = PlanarYUVLuminanceSource(rotated, w, h, 0, 0, w, h, false)

    val hit = runCatching { reader.decodeWithState(BinaryBitmap(HybridBinarizer(source))).text }.getOrNull()
    reader.reset()
    if (hit != null) return hit

    val fallback = runCatching { reader.decodeWithState(BinaryBitmap(GlobalHistogramBinarizer(source))).text }.getOrNull()
    reader.reset()
    return fallback
}
