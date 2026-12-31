package io.bridgerdroid.app.ui

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint
import android.graphics.Path as AndroidPath
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.ui.components.BridgerSlider
import java.io.ByteArrayOutputStream

private enum class SketchTool { PEN, HIGHLIGHTER, ERASER }
private enum class CanvasBg { TRANSPARENT, DARK, PAPER }

private data class SketchStroke(
    val tool: SketchTool,
    val color: Color,
    val widthPx: Float,
    val points: List<Offset>
)

private fun savePngToGallery(context: Context, pngBytes: ByteArray): Boolean = runCatching {
    val name = "BridgerSketch_${System.currentTimeMillis()}.png"
    val values = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, name)
        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/BridgerDroid")
        }
    }
    val uri = context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return@runCatching false
    context.contentResolver.openOutputStream(uri)?.use { it.write(pngBytes) } ?: return@runCatching false
    true
}.getOrDefault(false)

/**
 * Full-Featured Finger / S-Pen Sketch, Markup & Signature Studio.
 * Supports Pen, Highlighter, Eraser, Undo/Redo, Transparent/Dark/Paper backgrounds,
 * Save to Gallery, Share, and 1-tap PNG push directly to your Windows clipboard.
 */
@Composable
fun SketchPadCard(
    service: BridgeForegroundService?,
    onBanner: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val strokes = remember { mutableStateListOf<SketchStroke>() }
    val redoStack = remember { mutableStateListOf<SketchStroke>() }
    var activePoints by remember { mutableStateOf<List<Offset>>(emptyList()) }
    var tool by remember { mutableStateOf(SketchTool.PEN) }
    var canvasBg by remember { mutableStateOf(CanvasBg.TRANSPARENT) }
    var inkColor by remember { mutableStateOf(Color.White) }
    var brushSize by remember { mutableFloatStateOf(6f) }
    var stylusOnly by remember { mutableStateOf(false) }
    var canvasSize by remember { mutableStateOf(IntSize(800, 460)) }

    fun renderPng(): ByteArray {
        val w = canvasSize.width.coerceAtLeast(360)
        val h = canvasSize.height.coerceAtLeast(240)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val cv = AndroidCanvas(bmp)
        when (canvasBg) {
            CanvasBg.DARK -> cv.drawColor(android.graphics.Color.parseColor("#11131C"))
            CanvasBg.PAPER -> cv.drawColor(android.graphics.Color.WHITE)
            CanvasBg.TRANSPARENT -> Unit
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        val layerId = cv.saveLayer(0f, 0f, w.toFloat(), h.toFloat(), null)
        strokes.forEach { st ->
            if (st.points.size > 1) {
                paint.xfermode = if (st.tool == SketchTool.ERASER) PorterDuffXfermode(PorterDuff.Mode.CLEAR) else null
                paint.color = when (st.tool) {
                    SketchTool.HIGHLIGHTER -> st.color.copy(alpha = 0.38f).toArgb()
                    else -> st.color.toArgb()
                }
                paint.strokeWidth = when (st.tool) {
                    SketchTool.HIGHLIGHTER -> st.widthPx * 3.0f
                    SketchTool.ERASER -> st.widthPx * 2.8f
                    SketchTool.PEN -> st.widthPx
                }
                val ap = AndroidPath().apply {
                    moveTo(st.points.first().x, st.points.first().y)
                    for (i in 1 until st.points.size) lineTo(st.points[i].x, st.points[i].y)
                }
                cv.drawPath(ap, paint)
            }
        }
        cv.restoreToCount(layerId)
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        bmp.recycle()
        return out.toByteArray()
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(24.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                "Sketch & Signature Studio",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                "Sign documents, sketch quick diagrams, highlight notes, save to Gallery, or paste straight onto your PC.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            listOf(
                SketchTool.PEN to "Pen",
                SketchTool.HIGHLIGHTER to "Highlight",
                SketchTool.ERASER to "Eraser"
            ).forEachIndexed { idx, (t, lbl) ->
                SegmentedButton(
                    selected = tool == t,
                    onClick = { tool = t },
                    shape = SegmentedButtonDefaults.itemShape(index = idx, count = 3),
                    label = { Text(lbl, maxLines = 1) }
                )
            }
        }

        // Color swatches + S-Pen toggle (compact sizing so all swatches & S-Pen stay fully visible)
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf(
                Color.White,
                Color(0xFF818CF8),
                Color(0xFF60A5FA),
                Color(0xFF34D399),
                Color(0xFFFBBF24),
                Color(0xFFF87171),
                Color(0xFF0B0E14)
            ).forEach { c ->
                val selected = inkColor == c && tool != SketchTool.ERASER
                Box(
                    modifier = Modifier
                        .size(if (selected) 30.dp else 24.dp)
                        .clip(CircleShape)
                        .background(c)
                        .border(
                            width = if (selected) 2.5.dp else 1.dp,
                            color = if (selected) MaterialTheme.colorScheme.primary else Color.Gray.copy(alpha = 0.5f),
                            shape = CircleShape
                        )
                        .clickable {
                            inkColor = c
                            if (tool == SketchTool.ERASER) tool = SketchTool.PEN
                        }
                )
            }
            FilterChip(
                selected = stylusOnly,
                onClick = { stylusOnly = !stylusOnly },
                label = { Text("S-Pen", maxLines = 1, softWrap = false) }
            )
        }

        // Canvas surface
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(290.dp)
                .clip(RoundedCornerShape(18.dp))
                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(18.dp))
                .onSizeChanged { canvasSize = it }
                .pointerInput(tool, inkColor, brushSize, stylusOnly) {
                    detectDragGestures(
                        onDragStart = { start -> activePoints = listOf(start) },
                        onDrag = { change, _ ->
                            if (stylusOnly && change.type != PointerType.Stylus && change.type != PointerType.Eraser) {
                                return@detectDragGestures
                            }
                            change.consume()
                            activePoints = activePoints + change.position
                        },
                        onDragEnd = {
                            if (activePoints.size > 1) {
                                strokes.add(SketchStroke(tool, inkColor, brushSize, activePoints))
                                redoStack.clear()
                            }
                            activePoints = emptyList()
                        }
                    )
                }
        ) {
            // Background layer
            Canvas(modifier = Modifier.fillMaxSize()) {
                when (canvasBg) {
                    CanvasBg.DARK -> drawRect(Color(0xFF11131C))
                    CanvasBg.PAPER -> drawRect(Color.White)
                    CanvasBg.TRANSPARENT -> {
                        val cell = 26f
                        val cols = (size.width / cell).toInt() + 1
                        val rows = (size.height / cell).toInt() + 1
                        for (r in 0 until rows) {
                            for (c in 0 until cols) {
                                drawRect(
                                    color = if ((r + c) % 2 == 0) Color(0xFF282E3A) else Color(0xFF333B4A),
                                    topLeft = Offset(c * cell, r * cell),
                                    size = Size(cell, cell)
                                )
                            }
                        }
                    }
                }
            }
            // Isolated stroke layer so Eraser clears ink without punching holes in background
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
            ) {
                val drawStroke: (SketchStroke) -> Unit = { st ->
                    if (st.points.size > 1) {
                        val p = Path().apply {
                            moveTo(st.points.first().x, st.points.first().y)
                            for (i in 1 until st.points.size) lineTo(st.points[i].x, st.points[i].y)
                        }
                        val width = when (st.tool) {
                            SketchTool.HIGHLIGHTER -> st.widthPx * 3.0f
                            SketchTool.ERASER -> st.widthPx * 2.8f
                            SketchTool.PEN -> st.widthPx
                        }
                        drawPath(
                            p,
                            color = when (st.tool) {
                                SketchTool.HIGHLIGHTER -> st.color.copy(alpha = 0.38f)
                                SketchTool.ERASER -> Color.Transparent
                                SketchTool.PEN -> st.color
                            },
                            blendMode = if (st.tool == SketchTool.ERASER) BlendMode.Clear else BlendMode.SrcOver,
                            style = Stroke(width = width, cap = StrokeCap.Round, join = StrokeJoin.Round)
                        )
                    }
                }
                strokes.forEach(drawStroke)
                if (activePoints.size > 1) {
                    drawStroke(SketchStroke(tool, inkColor, brushSize, activePoints))
                }
            }
        }

        // Brush size slider
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text("Brush", style = MaterialTheme.typography.labelLarge)
            BridgerSlider(
                modifier = Modifier.weight(1f),
                value = brushSize,
                onValueChange = { brushSize = it },
                valueRange = 2f..22f,
                trackHeightDp = 12
            )
            Text("${brushSize.toInt()} px", style = MaterialTheme.typography.labelMedium)
        }

        // Background mode + Undo / Redo / Clear
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            FilterChip(
                selected = canvasBg == CanvasBg.TRANSPARENT,
                onClick = { canvasBg = CanvasBg.TRANSPARENT },
                label = { Text("Transparent", maxLines = 1) }
            )
            FilterChip(
                selected = canvasBg == CanvasBg.DARK,
                onClick = { canvasBg = CanvasBg.DARK },
                label = { Text("Dark", maxLines = 1) }
            )
            FilterChip(
                selected = canvasBg == CanvasBg.PAPER,
                onClick = {
                    canvasBg = CanvasBg.PAPER
                    if (inkColor == Color.White) inkColor = Color(0xFF0B0E14)
                },
                label = { Text("Paper", maxLines = 1) }
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                modifier = Modifier.weight(1f),
                onClick = { if (strokes.isNotEmpty()) redoStack.add(strokes.removeAt(strokes.lastIndex)) },
                enabled = strokes.isNotEmpty()
            ) { Text("Undo", maxLines = 1) }
            OutlinedButton(
                modifier = Modifier.weight(1f),
                onClick = { if (redoStack.isNotEmpty()) strokes.add(redoStack.removeAt(redoStack.lastIndex)) },
                enabled = redoStack.isNotEmpty()
            ) { Text("Redo", maxLines = 1) }
            OutlinedButton(
                modifier = Modifier.weight(1f),
                onClick = { strokes.clear(); redoStack.clear() },
                enabled = strokes.isNotEmpty()
            ) { Text("Clear", maxLines = 1) }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Button(
                modifier = Modifier.weight(1.4f),
                enabled = strokes.isNotEmpty(),
                onClick = {
                    val ok = service?.clipboardModule?.pushImagePng(scope, renderPng(), "Sketch PNG") == true
                    haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                    onBanner(if (ok) "Sent PNG sketch — paste it straight onto your PC!" else "Connect to PC first to send sketch.")
                }
            ) { Text("Send to PC", maxLines = 1) }
            OutlinedButton(
                modifier = Modifier.weight(1f),
                enabled = strokes.isNotEmpty(),
                onClick = {
                    val saved = savePngToGallery(context, renderPng())
                    onBanner(if (saved) "Saved to Pictures/BridgerDroid!" else "Could not save PNG to Gallery.")
                }
            ) { Text("Save PNG", maxLines = 1) }
        }
    }
}
