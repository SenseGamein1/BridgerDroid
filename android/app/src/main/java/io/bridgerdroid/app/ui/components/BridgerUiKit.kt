package io.bridgerdroid.app.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddBox
import androidx.compose.material.icons.automirrored.rounded.AlignHorizontalLeft
import androidx.compose.material.icons.automirrored.rounded.AlignHorizontalRight
import androidx.compose.material.icons.rounded.Assessment
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.EmojiEmotions
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Headphones
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material.icons.rounded.MonitorHeart
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.ScreenshotMonitor
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material.icons.rounded.Terminal
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.Videocam
import androidx.compose.material.icons.rounded.ViewCarousel
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/** 1. Cohesive Material 3 Permissions Health Card */
data class PermissionRowItem(
    val id: String,
    val title: String,
    val subtitle: String,
    val granted: Boolean,
    val actionLabel: String = "Enable",
    val onFix: () -> Unit,
)

@Composable
fun PermissionsHealthCard(
    permissions: List<PermissionRowItem>,
    usbConnected: Boolean,
    onRunUsbBoost: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val missingCount = permissions.count { !it.granted }
    val allHealthy = missingCount == 0
    var expanded by remember(allHealthy) { mutableStateOf(!allHealthy) }

    val badgeBg = if (allHealthy) Color(0xFF143528) else MaterialTheme.colorScheme.errorContainer
    val badgeFg = if (allHealthy) Color(0xFF34D399) else MaterialTheme.colorScheme.onErrorContainer

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        tonalElevation = 1.dp,
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .clickable { expanded = !expanded }
                    .padding(vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(badgeBg),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = if (allHealthy) Icons.Rounded.VerifiedUser else Icons.Rounded.WarningAmber,
                        contentDescription = null,
                        tint = badgeFg,
                        modifier = Modifier.size(20.dp),
                    )
                }

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (allHealthy) "All ${permissions.size} permissions ready" else "$missingCount permission${if (missingCount > 1) "s" else ""} need attention",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = if (allHealthy) "Background sync, notifications & gallery healthy" else "Tap to grant for seamless background sync",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Icon(
                    imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    contentDescription = if (expanded) "Collapse" else "Expand",
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            AnimatedVisibility(
                visible = expanded,
                enter = expandVertically() + fadeIn(),
                exit = shrinkVertically() + fadeOut(),
            ) {
                Column(
                    modifier = Modifier.padding(top = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f))

                    permissions.forEach { item ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(if (item.granted) Color(0xFF34D399) else Color(0xFFFBBF24)),
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = item.title,
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Medium,
                                )
                                Text(
                                    text = item.subtitle,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            if (item.granted) {
                                Text(
                                    text = "Ready",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = Color(0xFF34D399),
                                )
                            } else {
                                FilledTonalButton(
                                    onClick = item.onFix,
                                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                                ) {
                                    Text(item.actionLabel, style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                    }

                    if (usbConnected && !allHealthy && onRunUsbBoost != null) {
                        Spacer(Modifier.height(2.dp))
                        Button(
                            onClick = onRunUsbBoost,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(14.dp),
                        ) {
                            Icon(Icons.Rounded.Bolt, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("1-Click USB Permission Boost")
                        }
                    }
                }
            }
        }
    }
}

/** 2. Smooth Non-Zero-Spiking Sparkline */
@Composable
fun SmoothSparkline(
    samples: List<Float>,
    lineColor: Color,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier = modifier.height(34.dp).fillMaxWidth()) {
        if (samples.isEmpty()) return@Canvas
        val plotted = if (samples.size == 1) listOf(samples.first(), samples.first()) else samples
        val w = size.width
        val h = size.height
        val padY = 4.dp.toPx()
        val usableH = (h - padY * 2).coerceAtLeast(1f)
        val stepX = w / (plotted.size - 1).coerceAtLeast(1)

        val points = plotted.mapIndexed { idx, raw ->
            val v = raw.coerceIn(0f, 100f) / 100f
            Offset(x = idx * stepX, y = h - padY - (v * usableH))
        }

        val linePath = Path().apply {
            moveTo(points.first().x, points.first().y)
            for (i in 1 until points.size) {
                val prev = points[i - 1]
                val curr = points[i]
                val midX = (prev.x + curr.x) / 2f
                cubicTo(midX, prev.y, midX, curr.y, curr.x, curr.y)
            }
        }

        val fillPath = Path().apply {
            addPath(linePath)
            lineTo(points.last().x, h)
            lineTo(points.first().x, h)
            close()
        }

        drawPath(
            path = fillPath,
            brush = Brush.verticalGradient(
                colors = listOf(lineColor.copy(alpha = 0.28f), Color.Transparent),
            ),
        )
        drawPath(
            path = linePath,
            color = lineColor,
            style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
        )
    }
}

/** 3. Expressive Chunky Capsule Slider with distinct tactile handle & safe padding */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BridgerSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    valueRange: ClosedFloatingPointRange<Float> = 0f..1f,
    onValueChangeFinished: (() -> Unit)? = null,
    enabled: Boolean = true,
    accentColor: Color = MaterialTheme.colorScheme.primary,
    trackHeightDp: Int = 16,
) {
    Slider(
        value = value,
        onValueChange = onValueChange,
        onValueChangeFinished = onValueChangeFinished,
        valueRange = valueRange,
        enabled = enabled,
        modifier = modifier.height((trackHeightDp + 22).dp),
        colors = SliderDefaults.colors(
            thumbColor = accentColor,
            activeTrackColor = accentColor,
            inactiveTrackColor = MaterialTheme.colorScheme.surfaceContainerHighest,
            disabledThumbColor = MaterialTheme.colorScheme.outline,
            disabledActiveTrackColor = MaterialTheme.colorScheme.outline.copy(alpha = 0.4f),
        ),
        thumb = {
            Box(
                modifier = Modifier
                    .width(8.dp)
                    .height((trackHeightDp + 16).dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(if (enabled) accentColor else MaterialTheme.colorScheme.outline)
            )
        },
        track = { sliderState ->
            SliderDefaults.Track(
                sliderState = sliderState,
                drawStopIndicator = {},
                thumbTrackGapSize = 6.dp,
                colors = SliderDefaults.colors(
                    activeTrackColor = accentColor,
                    inactiveTrackColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                ),
                modifier = Modifier
                    .height(trackHeightDp.dp)
                    .clip(RoundedCornerShape(999.dp)),
            )
        },
    )
}

/** 4. Accurate Distinct Material Icons for PC Dock Actions */
fun dockIconForAction(actionId: String, label: String): ImageVector {
    val key = "$actionId $label".lowercase()
    return when {
        "new tab" in key || "new_tab" in key || "ctrl+t" in key -> Icons.Rounded.AddBox
        "close tab" in key || "close_tab" in key || "ctrl+w" in key -> Icons.Rounded.Close
        "reopen" in key || "ctrl+shift+t" in key -> Icons.Rounded.History
        "snap left" in key || "snap_l" in key || "win+left" in key -> Icons.AutoMirrored.Rounded.AlignHorizontalLeft
        "snap right" in key || "snap_r" in key || "win+right" in key -> Icons.AutoMirrored.Rounded.AlignHorizontalRight
        "next desk" in key || "desk_r" in key || "virtual" in key -> Icons.Rounded.ViewCarousel
        "snip" in key || "screenshot" in key -> Icons.Rounded.ScreenshotMonitor
        "lock" in key -> Icons.Rounded.Lock
        "monitor" in key || "display" in key || "mon_off" in key -> Icons.Rounded.MonitorHeart
        "task" in key -> Icons.Rounded.Assessment
        "emoji" in key -> Icons.Rounded.EmojiEmotions
        "clipboard" in key || "clip" in key -> Icons.Rounded.ContentPaste
        "mute" in key && "mic" in key -> Icons.Rounded.MicOff
        "camera" in key || "cam" in key -> Icons.Rounded.Videocam
        "audio" in key || "output" in key -> Icons.Rounded.Headphones
        "play" in key || "pause" in key -> Icons.Rounded.PlayArrow
        "next" in key -> Icons.Rounded.SkipNext
        "prev" in key -> Icons.Rounded.SkipPrevious
        "sleep" in key -> Icons.Rounded.Bedtime
        "terminal" in key || "termux" in key -> Icons.Rounded.Terminal
        else -> Icons.Rounded.Bolt
    }
}

/** 5. Safe Scroll ContentPadding for Bottom-Nav Screens */
@Composable
fun bridgerScrollPadding(
    horizontal: Int = 16,
    top: Int = 12,
    extraBottom: Int = 96,
): PaddingValues = PaddingValues(
    start = horizontal.dp,
    end = horizontal.dp,
    top = top.dp,
    bottom = extraBottom.dp,
)
