package io.bridgerdroid.app.ui

import android.graphics.Bitmap
import android.graphics.Canvas as AndroidCanvas
import android.graphics.Paint
import android.graphics.Path as AndroidPath
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import io.bridgerdroid.app.service.BridgeForegroundService
import java.io.ByteArrayOutputStream

private data class SketchStroke(
    val color: Color,
    val widthPx: Float,
    val points: List<Offset>
)

/**
 * Finger / Samsung S-Pen Sketch & Signature Pad.
 * Exports a transparent PNG straight to the Windows clipboard in 1 tap.
 */
@Composable
fun SketchPadCard(
    service: BridgeForegroundService?,
    onBanner: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val strokes = remember { mutableStateListOf<SketchStroke>() }
    var activePoints by remember { mutableStateOf<List<Offset>>(emptyList()) }
    var inkColor by remember { mutableStateOf(Color(0xFF111827)) }
    var strokeW by remember { mutableIntStateOf(6) }
    var canvasSize by remember { mutableStateOf(IntSize(800, 400)) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Text(
            "Quick Sign / Sketch Pad",
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.SemiBold
        )
        Text(
            "Sign with finger or S-Pen → transparent PNG lands directly in your Windows clipboard.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )

        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(
                "Black" to Color(0xFF111827),
                "Blue" to Color(0xFF1D4ED8),
                "Red" to Color(0xFFDC2626),
                "White" to Color.White
            ).forEach { (label, c) ->
                FilterChip(
                    selected = inkColor == c,
                    onClick = { inkColor = c },
                    label = { Text(label) }
                )
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(190.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(if (inkColor == Color.White) Color(0xFF181B26) else Color.White)
                .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(16.dp))
                .onSizeChanged { canvasSize = it }
                .pointerInput(inkColor, strokeW) {
                    detectDragGestures(
                        onDragStart = { start -> activePoints = listOf(start) },
                        onDrag = { change, _ ->
                            change.consume()
                            activePoints = activePoints + change.position
                        },
                        onDragEnd = {
                            if (activePoints.size > 1) {
                                strokes.add(SketchStroke(inkColor, strokeW.toFloat(), activePoints))
                            }
                            activePoints = emptyList()
                        }
                    )
                }
        ) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val drawStroke: (SketchStroke) -> Unit = { st ->
                    if (st.points.size > 1) {
                        val p = Path().apply {
                            moveTo(st.points.first().x, st.points.first().y)
                            for (i in 1 until st.points.size) {
                                lineTo(st.points[i].x, st.points[i].y)
                            }
                        }
                        drawPath(
                            p,
                            color = st.color,
                            style = Stroke(width = st.widthPx, cap = StrokeCap.Round, join = StrokeJoin.Round)
                        )
                    }
                }
                strokes.forEach(drawStroke)
                if (activePoints.size > 1) {
                    drawStroke(SketchStroke(inkColor, strokeW.toFloat(), activePoints))
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                modifier = Modifier.weight(1f),
                onClick = {
                    if (strokes.isNotEmpty()) strokes.removeAt(strokes.lastIndex)
                },
                enabled = strokes.isNotEmpty()
            ) { Text("Undo", maxLines = 1) }
            OutlinedButton(
                modifier = Modifier.weight(1f),
                onClick = { strokes.clear() },
                enabled = strokes.isNotEmpty()
            ) { Text("Clear", maxLines = 1) }
            FilterChip(
                selected = strokeW == 10,
                onClick = { strokeW = if (strokeW == 6) 10 else 6 },
                label = { Text(if (strokeW == 10) "Bold" else "Fine", maxLines = 1) }
            )
        }
        Button(
            modifier = Modifier.fillMaxWidth(),
            enabled = strokes.isNotEmpty(),
            onClick = {
                val w = canvasSize.width.coerceAtLeast(320)
                val h = canvasSize.height.coerceAtLeast(180)
                val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                val cv = AndroidCanvas(bmp)
                val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    style = Paint.Style.STROKE
                    strokeCap = Paint.Cap.ROUND
                    strokeJoin = Paint.Join.ROUND
                }
                strokes.forEach { st ->
                    if (st.points.size > 1) {
                        paint.color = st.color.toArgb()
                        paint.strokeWidth = st.widthPx
                        val ap = AndroidPath().apply {
                            moveTo(st.points.first().x, st.points.first().y)
                            for (i in 1 until st.points.size) {
                                lineTo(st.points[i].x, st.points[i].y)
                            }
                        }
                        cv.drawPath(ap, paint)
                    }
                }
                val out = ByteArrayOutputStream()
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
                bmp.recycle()
                val ok = service?.clipboardModule?.pushImagePng(scope, out.toByteArray(), "Signature Sketch") == true
                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                onBanner(if (ok) "Sent transparent PNG sketch to PC clipboard!" else "Connect to PC first to send sketch.")
            }
        ) { Text("Send Transparent PNG to PC", maxLines = 1) }
    }
}
