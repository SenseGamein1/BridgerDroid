package io.bridgerdroid.app.ui

import android.app.Activity
import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Color as AndroidColor
import android.os.BatteryManager
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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

    // Lock to sensor landscape while Desk Stand is ON, and restore cleanly on exit/dispose
    DisposableEffect(deskStandActive, activity) {
        if (deskStandActive) {
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        onDispose {
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            if (deskStandActive) onDeskStandChanged(false)
        }
    }

    val activePage = remember(pages, activePageId) {
        pages.firstOrNull { it.id == activePageId } ?: pages.firstOrNull()
    }

    if (deskStandActive) {
        DeskStandLandscapeDisplay(
            context = context,
            pages = pages,
            activePage = activePage,
            mixer = mixer,
            pcMedia = pcMedia,
            cpuRam = cpuRam,
            onSelectPage = { service?.dockModule?.selectPage(it) },
            onTriggerTile = { tile ->
                if (tile.actionKind == "termux") {
                    val ok = service?.termuxBridge?.runTermuxScript(tile.payload, "", true) == true
                    onBanner(if (ok) "Ran Termux '${tile.label}'" else "Install Termux & grant RUN_COMMAND")
                } else {
                    service?.dockModule?.triggerTile(scope, tile)
                    onBanner("Sent '${tile.label}'")
                }
            },
            onMediaCmd = { service?.commsModule?.sendMediaCommand(scope, it) },
            onVolume = { id, v, m -> service?.dockModule?.setVolume(scope, id, v, m) },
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
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                FilterChip(
                    selected = false,
                    onClick = { onDeskStandChanged(true) },
                    leadingIcon = { Icon(Icons.Default.OpenInFull, contentDescription = null) },
                    label = { Text("Desk Stand") }
                )
            }
        }

        item(key = "page_chips") {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(pages, key = { it.id }) { p ->
                    FilterChip(
                        selected = p.id == activePage?.id,
                        onClick = { service?.dockModule?.selectPage(p.id) },
                        label = { Text(p.name) }
                    )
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
                            onClick = {
                                if (tile.actionKind == "termux") {
                                    val ok = service?.termuxBridge?.runTermuxScript(tile.payload, "", true) == true
                                    onBanner(if (ok) "Ran Termux '${tile.label}'" else "Install Termux & grant RUN_COMMAND")
                                } else {
                                    service?.dockModule?.triggerTile(scope, tile)
                                    onBanner("Sent '${tile.label}'")
                                }
                            }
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
                        onVolumeChange = { v -> service?.dockModule?.setVolume(scope, "__master__", v, null) },
                        onToggleMute = { service?.dockModule?.setVolume(scope, "__master__", null, !mixer.masterMuted) }
                    )

                    mixer.sessions.forEach { app ->
                        MixerSliderRow(
                            name = app.appName,
                            volume = app.volume,
                            muted = app.muted,
                            onVolumeChange = { v -> service?.dockModule?.setVolume(scope, app.sessionId, v, null) },
                            onToggleMute = { service?.dockModule?.setVolume(scope, app.sessionId, null, !app.muted) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DeskStandLandscapeDisplay(
    context: Context,
    pages: List<io.bridgerdroid.app.modules.DockPageUi>,
    activePage: io.bridgerdroid.app.modules.DockPageUi?,
    mixer: MixerStateUi,
    pcMedia: PcMediaInfo,
    cpuRam: Pair<Float, Float>,
    onSelectPage: (String) -> Unit,
    onTriggerTile: (DockTileUi) -> Unit,
    onMediaCmd: (MediaAction) -> Unit,
    onVolume: (String, Float?, Boolean?) -> Unit,
    onExit: () -> Unit
) {
    var timeStr by remember { mutableStateOf("") }
    var dateStr by remember { mutableStateOf("") }
    var batteryPct by remember { mutableStateOf(0) }

    LaunchedEffect(Unit) {
        val tf = SimpleDateFormat("HH:mm", Locale.getDefault())
        val df = SimpleDateFormat("EEE, MMM d", Locale.getDefault())
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        while (true) {
            val now = Date()
            timeStr = tf.format(now)
            dateStr = df.format(now)
            batteryPct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY).coerceIn(0, 100)
            delay(15_000L)
        }
    }

    Row(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .padding(horizontal = 18.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Left column: AMOLED Clock, Telemetry, Media & Master Volume
        Column(
            modifier = Modifier.weight(0.36f).fillMaxHeight(),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Column {
                Text(
                    timeStr,
                    color = Color(0xFFEDF0FF),
                    fontSize = 50.sp,
                    fontWeight = FontWeight.Light
                )
                Text(
                    "$dateStr · Phone $batteryPct%",
                    color = Color(0xFF8B93AB),
                    style = MaterialTheme.typography.bodySmall
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    "PC CPU ${cpuRam.first.toInt()}%  ·  RAM ${cpuRam.second.toInt()}%",
                    color = Color(0xFF727CF5),
                    style = MaterialTheme.typography.labelLarge
                )
            }

            Surface(
                shape = RoundedCornerShape(18.dp),
                color = Color(0xFF101218)
            ) {
                Column(modifier = Modifier.fillMaxWidth().padding(10.dp)) {
                    Text(
                        pcMedia.title.ifBlank { "No PC media" },
                        color = Color.White,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.labelLarge
                    )
                    Text(
                        pcMedia.artist.ifBlank { "Ready" },
                        color = Color.Gray,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.labelSmall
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
                }
            }

            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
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

        // Right column: Page tabs + 4-column horizontal Deck grid + Exit button
        Column(
            modifier = Modifier.weight(0.64f).fillMaxHeight(),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                LazyRow(
                    modifier = Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    items(pages, key = { it.id }) { p ->
                        FilterChip(
                            selected = p.id == activePage?.id,
                            onClick = { onSelectPage(p.id) },
                            label = { Text(p.name, maxLines = 1) }
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
                IconButton(onClick = onExit) {
                    Icon(Icons.Default.CloseFullscreen, contentDescription = "Exit Desk Stand", tint = Color.White)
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
            Text("${(localVol * 100).toInt()}%", style = MaterialTheme.typography.labelSmall)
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
