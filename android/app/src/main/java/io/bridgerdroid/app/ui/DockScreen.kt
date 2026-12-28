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
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.CloseFullscreen
import androidx.compose.material.icons.filled.OpenInFull
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.bridgerdroid.app.core.BiometricApproval
import io.bridgerdroid.app.modules.DockPageUi
import io.bridgerdroid.app.modules.DockTileUi
import io.bridgerdroid.app.modules.MixerStateUi
import io.bridgerdroid.app.modules.PcMediaInfo
import io.bridgerdroid.app.proto.MediaAction
import io.bridgerdroid.app.service.BridgeForegroundService
import kotlinx.coroutines.delay
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun DockScreen(
    service: BridgeForegroundService?,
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

    LaunchedEffect(service) {
        service?.dockModule?.requestMixerSync(scope)
    }

    BackHandler(enabled = deskStandActive) {
        activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        onDeskStandChanged(false)
    }

    DisposableEffect(deskStandActive, activity) {
        activity?.requestedOrientation = if (deskStandActive) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        onDispose {
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            if (deskStandActive) onDeskStandChanged(false)
        }
    }

    val activePage = remember(pages, activePageId) {
        pages.firstOrNull { it.id == activePageId } ?: pages.firstOrNull()
    }

    fun fireTile(tile: DockTileUi) {
        if (tile.actionKind == "termux") {
            val ok = service?.termuxBridge?.runTermuxScript(tile.payload, "", true) == true
            onBanner(if (ok) "Ran Termux '${tile.label}'" else "Install Termux & grant RUN_COMMAND")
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
        DeskStand2Display(
            context = context,
            pages = pages,
            activePage = activePage,
            mixer = mixer,
            pcMedia = pcMedia,
            cpuRam = cpuRam,
            onSelectPage = { service?.dockModule?.selectPage(it) },
            onTriggerTile = ::triggerTile,
            onMediaCmd = {
                view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                service?.commsModule?.sendMediaCommand(scope, it)
            },
            onVolume = { id, v, m ->
                view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                service?.dockModule?.setVolume(scope, id, v, m)
            },
            onRefreshMixer = { service?.dockModule?.requestMixerSync(scope) },
            onExit = { onDeskStandChanged(false) }
        )
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background),
        contentPadding = PaddingValues(16.dp),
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
                    leadingIcon = { Icon(Icons.Default.OpenInFull, contentDescription = null) },
                    label = { Text("Desk Stand", maxLines = 1) }
                )
            }
        }

        item(key = "page_chips") {
            if (pages.size <= 4) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    pages.forEach { p ->
                        val shortLabel = when {
                            p.name.equals("Windows Essentials", ignoreCase = true) -> "Essentials"
                            p.name.equals("Presentation", ignoreCase = true) -> "Present"
                            else -> p.name.split(" ").first()
                        }
                        val selected = p.id == activePage?.id
                        Surface(
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp),
                            color = if (selected) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
                            border = if (selected) null else androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            onClick = { service?.dockModule?.selectPage(p.id) }
                        ) {
                            Text(
                                shortLabel,
                                maxLines = 1,
                                softWrap = false,
                                overflow = TextOverflow.Ellipsis,
                                textAlign = TextAlign.Center,
                                fontSize = 12.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                color = if (selected) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 9.dp)
                            )
                        }
                    }
                }
            } else {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(pages, key = { it.id }) { p ->
                        FilterChip(
                            selected = p.id == activePage?.id,
                            onClick = { service?.dockModule?.selectPage(p.id) },
                            label = { Text(p.name, maxLines = 1, softWrap = false) }
                        )
                    }
                }
            }
        }

        if (activePage != null) {
            val rows = activePage.tiles.chunked(3)
            items(rows.indices.toList(), key = { "row_${activePage.id}_$it" }) { rowIdx ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    rows[rowIdx].forEach { tile ->
                        DockTileButton(
                            tile = tile,
                            dimmed = false,
                            tileHeight = 86,
                            modifier = Modifier.weight(1f),
                            onClick = { triggerTile(tile) }
                        )
                    }
                    repeat(3 - rows[rowIdx].size) {
                        Surface(modifier = Modifier.weight(1f), color = Color.Transparent) {}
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
                            pcMedia.artist.ifBlank { "Windows SMTC two-way sync" },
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
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Windows Volume Mixer", style = MaterialTheme.typography.titleMedium)
                        TextButton(onClick = { service?.dockModule?.requestMixerSync(scope) }) {
                            Icon(Icons.Default.Refresh, contentDescription = null)
                            Text(" Sync")
                        }
                    }

                    MixerSliderRow(
                        name = "Master Volume",
                        volume = mixer.masterVolume,
                        muted = mixer.masterMuted,
                        onVolumeChange = { v ->
                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                            service?.dockModule?.setVolume(scope, "__master__", v, null)
                        },
                        onToggleMute = { service?.dockModule?.setVolume(scope, "__master__", null, !mixer.masterMuted) }
                    )

                    mixer.sessions.forEach { app ->
                        MixerSliderRow(
                            name = app.appName,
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

/**
 * Horizontal AMOLED Desk Stand — 3 calm modes (ZERO breathing animations!):
 * 0: Clock & PC HUD  |  1: Vertical Audio Mixer  |  2: PC Dock Grid
 * Uses subtle 2px pixel-shift every 60s to protect OLED panels.
 */
@Composable
private fun DeskStand2Display(
    context: Context,
    pages: List<DockPageUi>,
    activePage: DockPageUi?,
    mixer: MixerStateUi,
    pcMedia: PcMediaInfo,
    cpuRam: Pair<Float, Float>,
    onSelectPage: (String) -> Unit,
    onTriggerTile: (DockTileUi) -> Unit,
    onMediaCmd: (MediaAction) -> Unit,
    onVolume: (String, Float?, Boolean?) -> Unit,
    onRefreshMixer: () -> Unit,
    onExit: () -> Unit
) {
    var mode by remember { mutableIntStateOf(0) }
    var timeStr by remember { mutableStateOf("") }
    var dateStr by remember { mutableStateOf("") }
    var batteryPct by remember { mutableIntStateOf(0) }
    var tempC by remember { mutableStateOf(0f) }
    var shiftIdx by remember { mutableIntStateOf(0) }
    var dimmedMode by remember { mutableStateOf(false) }
    var autoDimMode by remember { mutableStateOf(true) }
    var ambientLux by remember { mutableStateOf<Float?>(null) }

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
                val lux = event?.values?.firstOrNull() ?: return
                ambientLux = lux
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

    LaunchedEffect(Unit) {
        val tf = SimpleDateFormat("HH:mm", Locale.getDefault())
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

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .offset { IntOffset(sx, sy) }
            .padding(horizontal = 18.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("HUD & Clock", "Audio Mixer", "PC Dock").forEachIndexed { idx, label ->
                    FilterChip(
                        selected = mode == idx,
                        onClick = {
                            mode = idx
                            if (idx == 1) onRefreshMixer()
                        },
                        label = { Text(label, maxLines = 1, softWrap = false) }
                    )
                }
                FilterChip(
                    selected = autoDimMode,
                    onClick = { autoDimMode = !autoDimMode },
                    label = { Text(if (autoDimMode) "Auto-Dim" else "Auto", maxLines = 1, softWrap = false) }
                )
                FilterChip(
                    selected = dimmedMode,
                    onClick = { dimmedMode = !dimmedMode },
                    label = { Text(if (dimmedMode) "Dim ON" else "Dim", maxLines = 1, softWrap = false) }
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "$batteryPct% · ${"%.1f".format(tempC)}°C",
                    color = Color(0xFF94A3B8),
                    style = MaterialTheme.typography.labelMedium.merge(TextStyle(fontFeatureSettings = "tnum"))
                )
                IconButton(onClick = onExit) {
                    Icon(Icons.Default.CloseFullscreen, contentDescription = "Exit Desk Stand", tint = Color.White)
                }
            }
        }

        when (mode) {
            0 -> {
                Row(
                    modifier = Modifier.fillMaxSize(),
                    horizontalArrangement = Arrangement.spacedBy(20.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(
                        modifier = Modifier.weight(0.55f),
                        verticalArrangement = Arrangement.Center
                    ) {
                        Text(
                            timeStr,
                            color = Color(0xFFEDF0FF),
                            fontSize = 84.sp,
                            fontWeight = FontWeight.Light,
                            style = TextStyle(fontFeatureSettings = "tnum")
                        )
                        Text(
                            dateStr,
                            color = Color(0xFF8B93AB),
                            style = MaterialTheme.typography.titleMedium
                        )
                        Spacer(Modifier.height(14.dp))
                        Surface(shape = RoundedCornerShape(18.dp), color = Color(0xFF101218)) {
                            Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    "PC CPU ${cpuRam.first.toInt()}%",
                                    color = Color(0xFFCBD5E1),
                                    style = MaterialTheme.typography.labelLarge.merge(TextStyle(fontFeatureSettings = "tnum"))
                                )
                                LinearProgressIndicator(
                                    progress = { (cpuRam.first / 100f).coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(99.dp))
                                )
                                Text(
                                    "PC RAM ${cpuRam.second.toInt()}%",
                                    color = Color(0xFFCBD5E1),
                                    style = MaterialTheme.typography.labelLarge.merge(TextStyle(fontFeatureSettings = "tnum"))
                                )
                                LinearProgressIndicator(
                                    progress = { (cpuRam.second / 100f).coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(99.dp))
                                )
                            }
                        }
                    }

                    Surface(
                        modifier = Modifier.weight(0.45f),
                        shape = RoundedCornerShape(22.dp),
                        color = Color(0xFF101218)
                    ) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Text("Now Playing", color = Color(0xFF727CF5), style = MaterialTheme.typography.labelMedium)
                            Text(
                                pcMedia.title.ifBlank { "Idle" },
                                color = Color.White,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                style = MaterialTheme.typography.titleMedium
                            )
                            Text(
                                pcMedia.artist.ifBlank { "Ready on Windows SMTC" },
                                color = Color(0xFF94A3B8),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceEvenly
                            ) {
                                IconButton(onClick = { onMediaCmd(MediaAction.MEDIA_PREV) }) {
                                    Icon(Icons.Default.SkipPrevious, contentDescription = "Prev", tint = Color.White)
                                }
                                IconButton(onClick = { onMediaCmd(MediaAction.MEDIA_PLAY_PAUSE) }) {
                                    Icon(
                                        if (pcMedia.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                        contentDescription = "Play/Pause",
                                        tint = Color(0xFF727CF5)
                                    )
                                }
                                IconButton(onClick = { onMediaCmd(MediaAction.MEDIA_NEXT) }) {
                                    Icon(Icons.Default.SkipNext, contentDescription = "Next", tint = Color.White)
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(onClick = { onVolume("__master__", null, !mixer.masterMuted) }) {
                                    Icon(
                                        if (mixer.masterMuted) Icons.AutoMirrored.Filled.VolumeOff
                                        else Icons.AutoMirrored.Filled.VolumeUp,
                                        contentDescription = "Mute",
                                        tint = Color.White
                                    )
                                }
                                var vol by remember(mixer.masterVolume) { mutableStateOf(mixer.masterVolume) }
                                Slider(
                                    modifier = Modifier.weight(1f),
                                    value = vol,
                                    onValueChange = { vol = it },
                                    onValueChangeFinished = { onVolume("__master__", vol, null) }
                                )
                            }
                        }
                    }
                }
            }

            1 -> {
                // Physical Vertical Touch Audio Mixer
                val channels = remember(mixer) {
                    buildList {
                        add(Triple("__master__", "Master", mixer.masterVolume to mixer.masterMuted))
                        mixer.sessions.take(5).forEach {
                            add(Triple(it.sessionId, it.appName, it.volume to it.muted))
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxSize(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    channels.forEach { (id, name, vm) ->
                        var localV by remember(id, vm.first) { mutableStateOf(vm.first) }
                        Surface(
                            modifier = Modifier.weight(1f).fillMaxHeight(),
                            shape = RoundedCornerShape(18.dp),
                            color = Color(0xFF101218)
                        ) {
                            Column(
                                modifier = Modifier.fillMaxSize().padding(10.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    name.take(10),
                                    color = Color.White,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    style = MaterialTheme.typography.labelLarge
                                )
                                Box(
                                    modifier = Modifier.weight(1f).width(56.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Slider(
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
                // Stateful 4-column PC Dock Grid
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
                        LazyColumn(
                            modifier = Modifier.fillMaxSize(),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            items(rows.indices.toList(), key = { "land_${activePage.id}_$it" }) { rowIdx ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                                ) {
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

@Composable
private fun DockTileButton(
    tile: DockTileUi,
    dimmed: Boolean,
    tileHeight: Int,
    modifier: Modifier,
    onClick: () -> Unit
) {
    val parsedColor = remember(tile.color) {
        runCatching { Color(AndroidColor.parseColor(tile.color)) }.getOrDefault(Color(0xFF4F5DE8))
    }
    Surface(
        modifier = modifier.height(tileHeight.dp),
        shape = RoundedCornerShape(18.dp),
        color = if (dimmed) Color(0xFF14151C) else parsedColor.copy(alpha = 0.16f),
        onClick = onClick
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(8.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                tile.label,
                maxLines = 2,
                textAlign = TextAlign.Center,
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.SemiBold,
                color = if (dimmed) parsedColor else MaterialTheme.colorScheme.onSurface
            )
            Text(
                tile.payload.take(14),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.labelSmall,
                color = if (dimmed) Color(0xFF7D859B) else MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun MixerSliderRow(
    name: String,
    volume: Float,
    muted: Boolean,
    onVolumeChange: (Float) -> Unit,
    onToggleMute: () -> Unit
) {
    var localVol by remember(volume) { mutableStateOf(volume) }
    Column {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(name, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            Text(
                "${(localVol * 100).toInt()}%",
                style = MaterialTheme.typography.labelSmall.merge(TextStyle(fontFeatureSettings = "tnum"))
            )
            IconButton(onClick = onToggleMute) {
                Icon(
                    if (muted) Icons.AutoMirrored.Filled.VolumeOff else Icons.AutoMirrored.Filled.VolumeUp,
                    contentDescription = "Mute"
                )
            }
        }
        Slider(
            value = localVol,
            onValueChange = { localVol = it },
            onValueChangeFinished = { onVolumeChange(localVol) }
        )
    }
}
