package io.bridgerdroid.app.ui

import android.app.Activity
import android.content.Context
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.graphics.Color as AndroidColor
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.BatteryManager
import android.view.HapticFeedbackConstants
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.automirrored.filled.VolumeDown
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.AddBox
import androidx.compose.material.icons.filled.AlignHorizontalLeft
import androidx.compose.material.icons.filled.AlignHorizontalRight
import androidx.compose.material.icons.filled.AutoFixHigh
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CloseFullscreen
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.ContentPaste
import androidx.compose.material.icons.filled.Crop
import androidx.compose.material.icons.filled.DesktopAccessDisabled
import androidx.compose.material.icons.filled.EmojiEmotions
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.NightlightRound
import androidx.compose.material.icons.filled.OpenInFull
import androidx.compose.material.icons.filled.PanTool
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.filled.Speaker
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import io.bridgerdroid.app.core.BiometricApproval
import io.bridgerdroid.app.core.EditionCapabilities
import io.bridgerdroid.app.modules.DockPageUi
import io.bridgerdroid.app.modules.DockTileUi
import io.bridgerdroid.app.modules.MixerStateUi
import io.bridgerdroid.app.modules.PcMediaInfo
import io.bridgerdroid.app.proto.MediaAction
import io.bridgerdroid.app.proto.PowerAction
import androidx.compose.material.icons.rounded.Album
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.ui.components.BridgerSlider
import io.bridgerdroid.app.ui.components.SmoothSparkline
import io.bridgerdroid.app.ui.components.dockIconForAction
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object DeskStandState {
    @Volatile
    var active: Boolean = false
}

private fun tileIcon(tile: DockTileUi): ImageVector = when (tile.id) {
    "undo" -> Icons.AutoMirrored.Filled.Undo
    "redo" -> Icons.AutoMirrored.Filled.Redo
    "save" -> Icons.Default.Save
    "prev_s" -> Icons.Default.ChevronLeft
    "next_s" -> Icons.Default.ChevronRight
    "blank" -> Icons.Default.VisibilityOff
    "hand" -> Icons.Default.PanTool
    "comment" -> Icons.Default.Code
    "format" -> Icons.Default.AutoFixHigh
    "mute" -> Icons.AutoMirrored.Filled.VolumeOff
    "vol_dn" -> Icons.AutoMirrored.Filled.VolumeDown
    "vol_up" -> Icons.AutoMirrored.Filled.VolumeUp
    else -> dockIconForAction(tile.id, tile.label)
}

private fun friendlyTileSub(tile: DockTileUi): String = when (tile.payload.replace("power:", "").trim()) {
    "prev" -> "Previous"
    "play_pause" -> "Toggle Play"
    "next" -> "Next Track"
    "VolMute" -> "Mute PC"
    "VolDown" -> "Volume −"
    "VolUp" -> "Volume +"
    "lock" -> "Lock Screen"
    "monitor_off" -> "Display Off"
    "sleep" -> "Sleep PC"
    "B" -> "Blank Screen"
    else -> tile.payload.replace("power:", "").trim().take(16)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DockScreen(
    service: BridgeForegroundService?,
    connected: Boolean,
    deskStandActive: Boolean,
    onDeskStandChanged: (Boolean) -> Unit,
    onBanner: (String) -> Unit
) {
    val context = LocalContext.current
    val view = LocalView.current
    val activity = context as? Activity
    val scope = rememberCoroutineScope()
    val pages by (service?.dockModule?.pages?.collectAsState() ?: remember { mutableStateOf(emptyList()) })
    val activePageId by (service?.dockModule?.activePageId?.collectAsState() ?: remember { mutableStateOf("essentials") })
    val mixer by (service?.dockModule?.mixer?.collectAsState() ?: remember { mutableStateOf(MixerStateUi()) })
    val pcMedia by (service?.commsModule?.pcMedia?.collectAsState() ?: remember { mutableStateOf(PcMediaInfo()) })
    val cpuRam by (service?.commsModule?.pcCpuRam?.collectAsState() ?: remember { mutableStateOf(0f to 0f) })
    val sessionState by (service?.session?.state?.collectAsState() ?: remember { mutableStateOf(io.bridgerdroid.app.core.SessionState()) })

    // Live auto-sync Windows Volume Mixer every 3s while Dock tab is visible (no manual Sync button needed!)
    LaunchedEffect(service) {
        while (true) {
            service?.dockModule?.requestMixerSync(scope)
            delay(3_000L)
        }
    }

    BackHandler(enabled = deskStandActive) {
        DeskStandState.active = false
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        onDeskStandChanged(false)
    }

    DisposableEffect(deskStandActive, activity) {
        DeskStandState.active = deskStandActive
        val win = activity?.window
        if (win != null) {
            val ctrl = WindowCompat.getInsetsController(win, win.decorView)
            ctrl.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (deskStandActive) {
                ctrl.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                ctrl.show(WindowInsetsCompat.Type.systemBars())
            }
        }
        activity?.requestedOrientation = if (deskStandActive) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        onDispose {
            DeskStandState.active = false
            if (win != null) {
                WindowCompat.getInsetsController(win, win.decorView).show(WindowInsetsCompat.Type.systemBars())
            }
            if (deskStandActive) {
                activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                onDeskStandChanged(false)
            }
        }
    }

    val activePage = remember(pages, activePageId) {
        pages.firstOrNull { it.id == activePageId } ?: pages.firstOrNull()
    }

    fun fireTile(tile: DockTileUi) {
        if (tile.actionKind == "termux") {
            val ok = EditionCapabilities.runTermuxScript(tile.payload, "", true)
            onBanner(if (ok) "Ran Termux '${tile.label}'" else "Install Termux & grant RUN_COMMAND (Full APK)")
        } else {
            service?.dockModule?.triggerTile(scope, tile)
            onBanner("Triggered '${tile.label}'")
        }
    }

    fun triggerTile(tile: DockTileUi) {
        view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
        val needsApproval = tile.confirm || (tile.actionKind == "power" && (tile.payload == "restart" || tile.payload == "shutdown"))
        if (needsApproval) {
            BiometricApproval.request(
                context = context,
                title = "Approve PC Action",
                subtitle = tile.label,
                onApproved = { fireTile(tile) },
                onCancelled = { msg -> if (msg.isNotBlank()) onBanner("Cancelled: $msg") }
            )
        } else {
            fireTile(tile)
        }
    }

    if (deskStandActive) {
        DeskStandDisplay(
            context = context,
            pages = pages,
            activePage = activePage,
            mixer = mixer,
            pcMedia = pcMedia,
            cpuRam = cpuRam,
            linkLabel = if (sessionState.connected) {
                "${if (sessionState.transport.contains("USB", true)) "USB" else "LAN"} · ${sessionState.rttMs ?: "—"}ms"
            } else "Offline",
            onSelectPage = { service?.dockModule?.selectPage(it) },
            onTriggerTile = ::triggerTile,
            onQuickPower = { act ->
                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                service?.dockModule?.sendPower(scope, act)
            },
            onMediaCmd = {
                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                service?.commsModule?.sendMediaCommand(scope, it)
            },
            onVolume = { id, v, m ->
                view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                service?.dockModule?.setVolume(scope, id, v, m)
            },
            onSwitchOutput = {
                val outs = mixer.outputs
                if (outs.size > 1) {
                    val curIdx = outs.indexOfFirst { it.isDefault }.coerceAtLeast(0)
                    val nextOut = outs[(curIdx + 1) % outs.size]
                    view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                    service?.dockModule?.setDefaultOutput(scope, nextOut.endpointId)
                } else {
                    service?.dockModule?.requestMixerSync(scope)
                }
            },
            onExit = { onDeskStandChanged(false) }
        )
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "dock_header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        "Custom PC Dock",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        "PC CPU ${cpuRam.first.toInt()}% · RAM ${cpuRam.second.toInt()}%",
                        style = MaterialTheme.typography.bodySmall.merge(TextStyle(fontFeatureSettings = "tnum")),
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                FilterChip(
                    selected = false,
                    onClick = { onDeskStandChanged(true) },
                    leadingIcon = { Icon(Icons.Default.OpenInFull, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    label = { Text("Desk Stand", maxLines = 1) }
                )
            }
        }

        item(key = "page_chips") {
            if (pages.size in 1..4) {
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    pages.forEachIndexed { idx, p ->
                        val shortLabel = when {
                            p.name.equals("Windows Essentials", ignoreCase = true) -> "Essentials"
                            p.name.equals("Presentation", ignoreCase = true) -> "Present"
                            else -> p.name.split(" ").first()
                        }
                        val selected = p.id == activePage?.id
                        SegmentedButton(
                            selected = selected,
                            onClick = {
                                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                service?.dockModule?.selectPage(p.id)
                            },
                            shape = SegmentedButtonDefaults.itemShape(index = idx, count = pages.size),
                            colors = SegmentedButtonDefaults.colors(
                                activeContainerColor = MaterialTheme.colorScheme.primaryContainer,
                                activeContentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                                inactiveContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                                inactiveContentColor = MaterialTheme.colorScheme.onSurfaceVariant
                            ),
                            icon = {},
                            label = {
                                Text(
                                    shortLabel,
                                    maxLines = 1,
                                    softWrap = false,
                                    overflow = TextOverflow.Ellipsis,
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                                )
                            }
                        )
                    }
                }
            } else if (pages.isNotEmpty()) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(pages, key = { it.id }) { p ->
                        FilterChip(
                            selected = p.id == activePage?.id,
                            onClick = {
                                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                service?.dockModule?.selectPage(p.id)
                            },
                            label = { Text(p.name, maxLines = 1, softWrap = false) }
                        )
                    }
                }
            }
        }

        if (activePage != null) {
            item(key = "dock_tiles_animated") {
                val activeIdx = remember(pages, activePage) {
                    pages.indexOfFirst { it.id == activePage.id }.coerceAtLeast(0)
                }
                AnimatedContent(
                    targetState = activeIdx to activePage,
                    transitionSpec = {
                        val dir = if (targetState.first >= initialState.first) 1 else -1
                        (slideInHorizontally(tween(180)) { it / 6 * dir } + fadeIn(tween(180))) togetherWith
                            (slideOutHorizontally(tween(140)) { -it / 6 * dir } + fadeOut(tween(110)))
                    },
                    label = "dock_page_switch"
                ) { (_, page) ->
                    val rows = page.tiles.chunked(3)
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        rows.forEach { rowTiles ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                rowTiles.forEach { tile ->
                                    DockTileButton(
                                        tile = tile,
                                        dimmed = false,
                                        tileHeight = 92,
                                        modifier = Modifier.weight(1f),
                                        onClick = { triggerTile(tile) }
                                    )
                                }
                                repeat(3 - rowTiles.size) {
                                    Surface(modifier = Modifier.weight(1f), color = Color.Transparent) {}
                                }
                            }
                        }
                    }
                }
            }
        }

        item(key = "now_playing") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            pcMedia.title.ifBlank { "No PC media playing" },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.titleSmall
                        )
                        Text(
                            pcMedia.artist.ifBlank { "Live SMTC control ready" },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Row {
                        IconButton(onClick = { service?.commsModule?.sendMediaCommand(scope, MediaAction.MEDIA_PREV) }) {
                            Icon(Icons.Default.SkipPrevious, contentDescription = "Previous")
                        }
                        IconButton(onClick = { service?.commsModule?.sendMediaCommand(scope, MediaAction.MEDIA_PLAY_PAUSE) }) {
                            Icon(
                                if (pcMedia.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                contentDescription = "Play or Pause"
                            )
                        }
                        IconButton(onClick = { service?.commsModule?.sendMediaCommand(scope, MediaAction.MEDIA_NEXT) }) {
                            Icon(Icons.Default.SkipNext, contentDescription = "Next")
                        }
                    }
                }
            }
        }

        item(key = "audio_mixer") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Default.Tune, contentDescription = null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.primary)
                            Text("Windows Audio Mixer", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = if (connected) Color(0xFF0E2A20) else MaterialTheme.colorScheme.surfaceContainerHigh
                        ) {
                            Text(
                                if (connected) "Live Sync" else "Offline",
                                style = MaterialTheme.typography.labelMedium,
                                color = if (connected) Color(0xFF6EE7B7) else MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                            )
                        }
                    }

                    MixerSliderRow(
                        name = "Master Volume",
                        isMaster = true,
                        volume = mixer.masterVolume,
                        muted = mixer.masterMuted,
                        onVolumeChange = { v ->
                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                            service?.dockModule?.setVolume(scope, "__master__", v, null)
                        },
                        onToggleMute = { service?.dockModule?.setVolume(scope, "__master__", null, !mixer.masterMuted) }
                    )

                    if (mixer.outputs.size > 1) {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(mixer.outputs, key = { it.endpointId }) { out ->
                                FilterChip(
                                    selected = out.isDefault,
                                    onClick = {
                                        view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                                        service?.dockModule?.setDefaultOutput(scope, out.endpointId)
                                    },
                                    label = { Text(out.name.take(20), maxLines = 1, overflow = TextOverflow.Ellipsis) }
                                )
                            }
                        }
                    }

                    if (mixer.sessions.isEmpty()) {
                        Text(
                            if (connected) "Per-app faders appear automatically when apps play audio on Windows."
                            else "Connect to your PC to adjust master and per-app volumes.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    } else {
                        mixer.sessions.forEach { app ->
                            MixerSliderRow(
                                name = app.appName,
                                isMaster = false,
                                volume = app.volume,
                                muted = app.muted,
                                onVolumeChange = { v ->
                                    view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                    service?.dockModule?.setVolume(scope, app.sessionId, v, null)
                                },
                                onToggleMute = { service?.dockModule?.setVolume(scope, app.sessionId, null, !app.muted) }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Sparkline(values: List<Float>, color: Color, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        drawLine(Color(0xFF1F2430), Offset(0f, size.height), Offset(size.width, size.height), strokeWidth = 1f)
        if (values.isEmpty()) return@Canvas
        val plotted = if (values.size == 1) listOf(values[0], values[0]) else values
        val strokePath = Path()
        val fillPath = Path()
        val stepX = size.width / (plotted.size - 1).coerceAtLeast(1)
        plotted.forEachIndexed { i, v ->
            val x = i * stepX
            val y = size.height - ((v.coerceIn(0f, 100f) / 100f) * size.height)
            if (i == 0) {
                strokePath.moveTo(x, y)
                fillPath.moveTo(x, size.height)
                fillPath.lineTo(x, y)
            } else {
                strokePath.lineTo(x, y)
                fillPath.lineTo(x, y)
            }
        }
        fillPath.lineTo(size.width, size.height)
        fillPath.close()
        drawPath(
            fillPath,
            brush = Brush.verticalGradient(
                colors = listOf(color.copy(alpha = 0.28f), Color.Transparent),
                startY = 0f,
                endY = size.height
            )
        )
        drawPath(strokePath, color = color, style = Stroke(width = 3.0f, cap = StrokeCap.Round))
    }
}

/**
 * True Immersive AMOLED Desk Stand — HorizontalPager across:
 * 0: Clock, 60s Sparklines & Smart Idle Hero Tiles | 1: Vertical Audio Mixer | 2: PC Dock Grid
 * Zero duplicate status-bar clock/battery, auto-fading chrome after 5s idle, 2px/60s pixel-shift.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DeskStandDisplay(
    context: Context,
    pages: List<DockPageUi>,
    activePage: DockPageUi?,
    mixer: MixerStateUi,
    pcMedia: PcMediaInfo,
    cpuRam: Pair<Float, Float>,
    linkLabel: String,
    onSelectPage: (String) -> Unit,
    onTriggerTile: (DockTileUi) -> Unit,
    onQuickPower: (PowerAction) -> Unit,
    onMediaCmd: (MediaAction) -> Unit,
    onVolume: (String, Float?, Boolean?) -> Unit,
    onSwitchOutput: () -> Unit,
    onExit: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val pagerState = rememberPagerState(initialPage = 0, pageCount = { 3 })
    var use24h by remember { mutableStateOf(true) }
    var chromeVisible by remember { mutableStateOf(true) }
    var lastTapMs by remember { mutableStateOf(System.currentTimeMillis()) }
    var timeStr by remember { mutableStateOf(SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date())) }
    var dateStr by remember { mutableStateOf(SimpleDateFormat("EEE, MMM d", Locale.getDefault()).format(Date())) }
    var batteryPct by remember { mutableIntStateOf(100) }
    var tempC by remember { mutableStateOf(0f) }
    var shiftIdx by remember { mutableIntStateOf(0) }
    var dimmedMode by remember { mutableStateOf(false) }
    var autoDimMode by remember { mutableStateOf(false) }
    var ambientLux by remember { mutableStateOf<Float?>(null) }
    val cpuHist = remember { mutableStateListOf<Float>() }
    val ramHist = remember { mutableStateListOf<Float>() }

    LaunchedEffect(cpuRam) {
        if (cpuRam.first > 0f || cpuRam.second > 0f) {
            cpuHist.add(cpuRam.first)
            if (cpuHist.size > 24) cpuHist.removeAt(0)
            ramHist.add(cpuRam.second)
            if (ramHist.size > 24) ramHist.removeAt(0)
        }
    }

    LaunchedEffect(lastTapMs, pagerState.currentPage) {
        chromeVisible = true
        if (pagerState.currentPage == 0) {
            delay(5_000L)
            chromeVisible = false
        }
    }

    DisposableEffect(autoDimMode, context) {
        if (!autoDimMode) {
            ambientLux = null
            return@DisposableEffect onDispose {}
        }
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        val light = sm?.getDefaultSensor(Sensor.TYPE_LIGHT)
        if (sm == null || light == null) return@DisposableEffect onDispose {}
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent?) {
                ambientLux = event?.values?.firstOrNull()
            }
            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }
        sm.registerListener(listener, light, SensorManager.SENSOR_DELAY_NORMAL)
        onDispose { sm.unregisterListener(listener) }
    }

    val effectiveBrightness = remember(dimmedMode, autoDimMode, ambientLux) {
        when {
            dimmedMode -> 0.06f
            autoDimMode && ambientLux != null -> when {
                ambientLux!! < 5f -> 0.06f
                ambientLux!! < 25f -> 0.16f
                ambientLux!! < 100f -> 0.42f
                else -> -1f
            }
            else -> -1f
        }
    }

    DisposableEffect(effectiveBrightness) {
        val win = (context as? Activity)?.window
        val lp = win?.attributes
        val orig = lp?.screenBrightness ?: -1f
        if (win != null && lp != null) {
            lp.screenBrightness = effectiveBrightness
            win.attributes = lp
        }
        onDispose {
            if (win != null && lp != null) {
                lp.screenBrightness = orig
                win.attributes = lp
            }
        }
    }

    val shiftOffsets = remember { listOf(0 to 0, 2 to 0, 2 to 2, 0 to 2, -2 to 0, -2 to -2) }
    val (sx, sy) = shiftOffsets[shiftIdx % shiftOffsets.size]

    LaunchedEffect(use24h) {
        val tf = SimpleDateFormat(if (use24h) "HH:mm" else "h:mm", Locale.getDefault())
        val df = SimpleDateFormat("EEE, MMM d", Locale.getDefault())
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        var ticks = 0
        while (true) {
            val now = Date()
            timeStr = tf.format(now)
            dateStr = df.format(now)
            batteryPct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY).coerceIn(0, 100)
            val bi = runCatching { context.registerReceiver(null, IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED)) }.getOrNull()
            tempC = (bi?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10f
            if (ticks > 0 && ticks % 4 == 0) shiftIdx++
            ticks++
            delay(15_000L)
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() }
            ) {
                lastTapMs = System.currentTimeMillis()
            }
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .offset { IntOffset(sx, sy) }
                .padding(horizontal = 22.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            AnimatedVisibility(visible = chromeVisible, enter = fadeIn(tween(180)), exit = fadeOut(tween(260))) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    SingleChoiceSegmentedButtonRow {
                        listOf("HUD", "Mixer", "Dock").forEachIndexed { idx, lbl ->
                            SegmentedButton(
                                selected = pagerState.currentPage == idx,
                                onClick = {
                                    lastTapMs = System.currentTimeMillis()
                                    scope.launch { pagerState.animateScrollToPage(idx) }
                                },
                                shape = SegmentedButtonDefaults.itemShape(index = idx, count = 3),
                                label = { Text(lbl, maxLines = 1) }
                            )
                        }
                    }

                    val compactDesk = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 640
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(if (compactDesk) 4.dp else 6.dp)
                    ) {
                        if (!compactDesk) {
                            Text(
                                "$linkLabel · $batteryPct% · ${"%.0f".format(tempC)}°C",
                                color = Color(0xFF94A3B8),
                                maxLines = 1,
                                style = MaterialTheme.typography.labelMedium.merge(TextStyle(fontFeatureSettings = "tnum"))
                            )
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = Color(0xFF141821),
                            onClick = { use24h = !use24h; lastTapMs = System.currentTimeMillis() }
                        ) {
                            Text(
                                if (use24h) "24h" else "12h",
                                color = Color(0xFFCBD5E1),
                                fontSize = 11.5.sp,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                            )
                        }
                        if (!compactDesk) {
                            FilterChip(
                                selected = autoDimMode,
                                onClick = { autoDimMode = !autoDimMode; lastTapMs = System.currentTimeMillis() },
                                label = { Text("Auto-Dim", maxLines = 1) }
                            )
                        }
                        FilterChip(
                            selected = dimmedMode,
                            onClick = { dimmedMode = !dimmedMode; lastTapMs = System.currentTimeMillis() },
                            label = { Text("Dim", maxLines = 1) }
                        )
                        IconButton(onClick = onExit) {
                            Icon(Icons.Default.CloseFullscreen, contentDescription = "Exit Desk Stand", tint = Color.White)
                        }
                    }
                }
            }

            val compactHud = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp < 360
            HorizontalPager(
                state = pagerState,
                modifier = Modifier.weight(1f).fillMaxWidth()
            ) { pageIdx ->
                when (pageIdx) {
                    0 -> {
                        Row(
                            modifier = Modifier.fillMaxSize(),
                            horizontalArrangement = Arrangement.spacedBy(if (compactHud) 12.dp else 22.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(
                                modifier = Modifier.weight(0.52f),
                                verticalArrangement = Arrangement.spacedBy(if (compactHud) 6.dp else 12.dp)
                            ) {
                                Text(
                                    timeStr,
                                    color = Color(0xFFF1F5F9),
                                    fontSize = if (compactHud) 52.sp else 86.sp,
                                    maxLines = 1,
                                    fontWeight = FontWeight.Light,
                                    style = TextStyle(fontFeatureSettings = "tnum")
                                )
                                Text(
                                    dateStr,
                                    color = Color(0xFF8B93AB),
                                    style = MaterialTheme.typography.titleMedium
                                )
                                Surface(shape = RoundedCornerShape(20.dp), color = Color(0xFF0E1117)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                                        horizontalArrangement = Arrangement.spacedBy(16.dp)
                                    ) {
                                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(
                                                "PC CPU ${cpuRam.first.toInt()}%",
                                                color = Color(0xFFCBD5E1),
                                                style = MaterialTheme.typography.labelLarge.merge(TextStyle(fontFeatureSettings = "tnum"))
                                            )
                                            SmoothSparkline(cpuHist, Color(0xFF60A5FA), Modifier.fillMaxWidth().height(34.dp))
                                        }
                                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(
                                                "PC RAM ${cpuRam.second.toInt()}%",
                                                color = Color(0xFFCBD5E1),
                                                style = MaterialTheme.typography.labelLarge.merge(TextStyle(fontFeatureSettings = "tnum"))
                                            )
                                            SmoothSparkline(ramHist, Color(0xFF34D399), Modifier.fillMaxWidth().height(34.dp))
                                        }
                                    }
                                }
                            }

                            // Smart Idle Shift: 6 Hero Dock tiles when idle, live SMTC card when playing!
                            AnimatedContent(
                                targetState = pcMedia.title.isNotBlank() && pcMedia.isPlaying,
                                transitionSpec = { fadeIn(tween(200)) togetherWith fadeOut(tween(160)) },
                                modifier = Modifier.weight(0.48f),
                                label = "desk_right"
                            ) { mediaActive ->
                                Surface(shape = RoundedCornerShape(22.dp), color = Color(0xFF0E1117)) {
                                    Column(
                                        modifier = Modifier.padding(16.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        if (mediaActive) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                                            ) {
                                                Surface(
                                                    shape = RoundedCornerShape(14.dp),
                                                    color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.28f),
                                                    modifier = Modifier.size(48.dp)
                                                ) {
                                                    Box(contentAlignment = Alignment.Center) {
                                                        Icon(
                                                            Icons.Rounded.Album,
                                                            contentDescription = null,
                                                            tint = Color(0xFF60A5FA),
                                                            modifier = Modifier.size(26.dp)
                                                        )
                                                    }
                                                }
                                                Column(modifier = Modifier.weight(1f)) {
                                                    Text(
                                                        pcMedia.sourceApp.ifBlank { "Now Playing" },
                                                        color = Color(0xFF60A5FA),
                                                        style = MaterialTheme.typography.labelMedium
                                                    )
                                                    Text(
                                                        pcMedia.title,
                                                        color = Color.White,
                                                        maxLines = 2,
                                                        overflow = TextOverflow.Ellipsis,
                                                        style = MaterialTheme.typography.titleMedium
                                                    )
                                                    Text(
                                                        pcMedia.artist.ifBlank { "Windows Media" },
                                                        color = Color(0xFF94A3B8),
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis
                                                    )
                                                }
                                            }
                                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                                IconButton(onClick = { onMediaCmd(MediaAction.MEDIA_PREV) }) {
                                                    Icon(Icons.Default.SkipPrevious, contentDescription = "Prev", tint = Color.White)
                                                }
                                                IconButton(onClick = { onMediaCmd(MediaAction.MEDIA_PLAY_PAUSE) }) {
                                                    Icon(Icons.Default.Pause, contentDescription = "Pause", tint = Color(0xFF60A5FA))
                                                }
                                                IconButton(onClick = { onMediaCmd(MediaAction.MEDIA_NEXT) }) {
                                                    Icon(Icons.Default.SkipNext, contentDescription = "Next", tint = Color.White)
                                                }
                                            }
                                        } else {
                                            Text("Quick Actions", color = Color(0xFF94A3B8), style = MaterialTheme.typography.labelMedium)
                                            val quickPairs = listOf(
                                                listOf(
                                                    Triple("Lock PC", Icons.Default.Lock) { onQuickPower(PowerAction.POWER_LOCK) },
                                                    Triple("Display Off", Icons.Default.NightlightRound) { onQuickPower(PowerAction.POWER_MONITOR_OFF) },
                                                    Triple("Sleep PC", Icons.Default.Bolt) { onQuickPower(PowerAction.POWER_SLEEP) },
                                                ),
                                                listOf(
                                                    Triple("Play / Pause", Icons.Default.PlayArrow) { onMediaCmd(MediaAction.MEDIA_PLAY_PAUSE) },
                                                    Triple("Prev Track", Icons.Default.SkipPrevious) { onMediaCmd(MediaAction.MEDIA_PREV) },
                                                    Triple("Next Track", Icons.Default.SkipNext) { onMediaCmd(MediaAction.MEDIA_NEXT) },
                                                )
                                            )
                                            quickPairs.forEach { row ->
                                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                    row.forEach { (lbl, ico, fn) ->
                                                        Surface(
                                                            modifier = Modifier.weight(1f).height(58.dp),
                                                            shape = RoundedCornerShape(14.dp),
                                                            color = Color(0xFF171B24),
                                                            onClick = fn
                                                        ) {
                                                            Column(
                                                                modifier = Modifier.fillMaxSize().padding(4.dp),
                                                                verticalArrangement = Arrangement.Center,
                                                                horizontalAlignment = Alignment.CenterHorizontally
                                                            ) {
                                                                Icon(ico, contentDescription = null, tint = Color(0xFFCBD5E1), modifier = Modifier.size(18.dp))
                                                                Text(lbl, color = Color(0xFFCBD5E1), fontSize = 10.5.sp, maxLines = 1)
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }

                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                            IconButton(onClick = { onVolume("__master__", null, !mixer.masterMuted) }) {
                                                Icon(
                                                    if (mixer.masterMuted) Icons.AutoMirrored.Filled.VolumeOff
                                                    else Icons.AutoMirrored.Filled.VolumeUp,
                                                    contentDescription = "Mute",
                                                    tint = if (mixer.masterMuted) Color(0xFFEF4444) else Color.White
                                                )
                                            }
                                            var vol by remember(mixer.masterVolume) { mutableStateOf(mixer.masterVolume) }
                                            BridgerSlider(
                                                modifier = Modifier.weight(1f),
                                                value = vol,
                                                onValueChange = { vol = it },
                                                onValueChangeFinished = { onVolume("__master__", vol, null) }
                                            )
                                            Text(
                                                "${(vol * 100).toInt()}%",
                                                color = Color(0xFFCBD5E1),
                                                style = MaterialTheme.typography.labelSmall.merge(TextStyle(fontFeatureSettings = "tnum")),
                                                modifier = Modifier.width(34.dp),
                                                textAlign = TextAlign.End
                                            )
                                        }
                                        val activeOut = mixer.outputs.firstOrNull { it.isDefault }?.name ?: "Audio Output"
                                        Surface(
                                            shape = RoundedCornerShape(999.dp),
                                            color = Color(0xFF171B24),
                                            onClick = onSwitchOutput
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                Icon(Icons.Default.Speaker, contentDescription = null, tint = Color(0xFF93C5FD), modifier = Modifier.size(14.dp))
                                                Text(
                                                    activeOut,
                                                    color = Color(0xFFCBD5E1),
                                                    fontSize = 11.sp,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    1 -> {
                        val channels = remember(mixer) {
                            buildList {
                                add(Triple("__master__", "Master", mixer.masterVolume to mixer.masterMuted))
                                mixer.sessions.take(5).forEach {
                                    add(Triple(it.sessionId, it.appName, it.volume to it.muted))
                                }
                            }
                        }
                        Row(modifier = Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            channels.forEach { (id, name, vm) ->
                                var localV by remember(id, vm.first) { mutableStateOf(vm.first) }
                                Surface(
                                    modifier = Modifier.weight(1f).fillMaxHeight(),
                                    shape = RoundedCornerShape(18.dp),
                                    color = Color(0xFF0E1117)
                                ) {
                                    Column(
                                        modifier = Modifier.fillMaxSize().padding(10.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.SpaceBetween
                                    ) {
                                        Text(name.take(10), color = Color.White, maxLines = 1, style = MaterialTheme.typography.labelLarge)
                                        Box(modifier = Modifier.weight(1f).width(56.dp), contentAlignment = Alignment.Center) {
                                            BridgerSlider(
                                                value = localV,
                                                onValueChange = { localV = it },
                                                onValueChangeFinished = { onVolume(id, localV, null) },
                                                modifier = Modifier
                                                    .width(150.dp)
                                                    .graphicsLayer {
                                                        rotationZ = 270f
                                                        transformOrigin = TransformOrigin(0.5f, 0.5f)
                                                    }
                                            )
                                        }
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(
                                                "${(localV * 100).toInt()}%",
                                                color = Color(0xFF94A3B8),
                                                style = MaterialTheme.typography.labelSmall.merge(TextStyle(fontFeatureSettings = "tnum"))
                                            )
                                            IconButton(onClick = { onVolume(id, null, !vm.second) }) {
                                                Icon(
                                                    if (vm.second) Icons.AutoMirrored.Filled.VolumeOff
                                                    else Icons.AutoMirrored.Filled.VolumeUp,
                                                    contentDescription = "Mute",
                                                    tint = if (vm.second) Color(0xFFEF4444) else Color.White
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    else -> {
                        Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(pages, key = { it.id }) { p ->
                                    FilterChip(
                                        selected = p.id == activePage?.id,
                                        onClick = { onSelectPage(p.id) },
                                        label = { Text(p.name, maxLines = 1) }
                                    )
                                }
                            }
                            if (activePage != null) {
                                val rows = activePage.tiles.chunked(4)
                                LazyColumn(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    items(rows.indices.toList(), key = { "land_${activePage.id}_$it" }) { rowIdx ->
                                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                            rows[rowIdx].forEach { tile ->
                                                DockTileButton(
                                                    tile = tile,
                                                    dimmed = true,
                                                    tileHeight = 76,
                                                    modifier = Modifier.weight(1f),
                                                    onClick = { onTriggerTile(tile) }
                                                )
                                            }
                                            repeat(4 - rows[rowIdx].size) {
                                                Surface(modifier = Modifier.weight(1f), color = Color.Transparent) {}
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DockTileButton(
    tile: DockTileUi,
    dimmed: Boolean,
    tileHeight: Int,
    modifier: Modifier,
    onClick: () -> Unit
) {
    val parsedColor = remember(tile.color) {
        runCatching { Color(AndroidColor.parseColor(tile.color)) }.getOrDefault(Color(0xFF727CF5))
    }
    Surface(
        modifier = modifier.height(tileHeight.dp),
        shape = RoundedCornerShape(18.dp),
        color = if (dimmed) Color(0xFF141821) else parsedColor.copy(alpha = 0.14f),
        border = BorderStroke(1.dp, parsedColor.copy(alpha = if (dimmed) 0.25f else 0.30f)),
        onClick = onClick
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(8.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Icon(
                tileIcon(tile),
                contentDescription = null,
                tint = parsedColor,
                modifier = Modifier.size(19.dp)
            )
            Spacer(Modifier.height(4.dp))
            Text(
                tile.label,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = if (dimmed) Color(0xFFE2E8F0) else MaterialTheme.colorScheme.onSurface
            )
            Text(
                friendlyTileSub(tile),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.labelSmall,
                color = if (dimmed) Color(0xFF7D859B) else MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MixerSliderRow(
    name: String,
    isMaster: Boolean = false,
    volume: Float,
    muted: Boolean,
    onVolumeChange: (Float) -> Unit,
    onToggleMute: () -> Unit
) {
    var localVol by remember(volume) { mutableStateOf(volume) }
    val accent = when {
        muted -> MaterialTheme.colorScheme.error
        isMaster -> MaterialTheme.colorScheme.primary
        else -> MaterialTheme.colorScheme.secondary
    }
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = if (isMaster) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.25f)
        else MaterialTheme.colorScheme.surfaceContainer
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = accent.copy(alpha = 0.16f),
                    modifier = Modifier.size(36.dp),
                    onClick = onToggleMute
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            if (muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                            contentDescription = "Mute",
                            tint = accent,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
                Text(
                    name,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = if (isMaster) FontWeight.Bold else FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerHighest
                ) {
                    Text(
                        if (muted) "Muted" else "${(localVol * 100).toInt()}%",
                        style = MaterialTheme.typography.labelLarge.merge(TextStyle(fontFeatureSettings = "tnum")),
                        fontWeight = FontWeight.SemiBold,
                        color = if (muted) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerHigh,
                    modifier = Modifier.size(36.dp),
                    onClick = {
                        val next = (localVol - 0.05f).coerceIn(0f, 1f)
                        localVol = next
                        onVolumeChange(next)
                    }
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("−", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    }
                }
                BridgerSlider(
                    value = localVol,
                    onValueChange = { localVol = it },
                    onValueChangeFinished = { onVolumeChange(localVol) },
                    accentColor = accent,
                    trackHeightDp = if (isMaster) 20 else 16,
                    modifier = Modifier.weight(1f)
                )
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerHigh,
                    modifier = Modifier.size(36.dp),
                    onClick = {
                        val next = (localVol + 0.05f).coerceIn(0f, 1f)
                        localVol = next
                        onVolumeChange(next)
                    }
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Text("+", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}
