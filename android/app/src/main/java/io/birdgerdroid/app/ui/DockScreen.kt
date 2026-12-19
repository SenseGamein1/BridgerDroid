package io.birdgerdroid.app.ui

import android.graphics.Color as AndroidColor
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.birdgerdroid.app.modules.DockTileUi
import io.birdgerdroid.app.modules.MixerStateUi
import io.birdgerdroid.app.modules.PcMediaInfo
import io.birdgerdroid.app.proto.MediaAction
import io.birdgerdroid.app.service.BridgeForegroundService

@Composable
fun DockScreen(
    service: BridgeForegroundService?,
    onBanner: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    val pages by (service?.dockModule?.pages?.collectAsState() ?: remember { mutableStateOf(emptyList()) })
    val activePageId by (service?.dockModule?.activePageId?.collectAsState() ?: remember { mutableStateOf("essentials") })
    val mixer by (service?.dockModule?.mixer?.collectAsState() ?: remember { mutableStateOf(MixerStateUi()) })
    val pcMedia by (service?.commsModule?.pcMedia?.collectAsState() ?: remember { mutableStateOf(PcMediaInfo()) })
    val cpuRam by (service?.commsModule?.pcCpuRam?.collectAsState() ?: remember { mutableStateOf(0f to 0f) })
    var amoledDimmed by remember { mutableStateOf(false) }

    LaunchedEffect(service) {
        service?.dockModule?.requestMixerSync(scope)
    }

    val activePage = remember(pages, activePageId) {
        pages.firstOrNull { it.id == activePageId } ?: pages.firstOrNull()
    }

    val bgColor = if (amoledDimmed) Color.Black else MaterialTheme.colorScheme.background

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(bgColor),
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
                        fontWeight = FontWeight.SemiBold,
                        color = if (amoledDimmed) Color.White else MaterialTheme.colorScheme.onBackground
                    )
                    Text(
                        "PC CPU ${cpuRam.first.toInt()}% · RAM ${cpuRam.second.toInt()}%",
                        style = MaterialTheme.typography.bodySmall,
                        color = if (amoledDimmed) Color.Gray else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                FilterChip(
                    selected = amoledDimmed,
                    onClick = { amoledDimmed = !amoledDimmed },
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
                            dimmed = amoledDimmed,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                service?.dockModule?.triggerTile(scope, tile)
                                onBanner("Sent '${tile.label}'")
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
                colors = CardDefaults.cardColors(
                    containerColor = if (amoledDimmed) Color(0xFF101014) else MaterialTheme.colorScheme.surfaceContainerLow
                )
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
                            style = MaterialTheme.typography.titleSmall,
                            color = if (amoledDimmed) Color.White else MaterialTheme.colorScheme.onSurface
                        )
                        Text(
                            pcMedia.artist.ifBlank { "Windows SMTC two-way sync" },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodySmall,
                            color = if (amoledDimmed) Color.Gray else MaterialTheme.colorScheme.onSurfaceVariant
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
                colors = CardDefaults.cardColors(
                    containerColor = if (amoledDimmed) Color(0xFF101014) else MaterialTheme.colorScheme.surfaceContainerLow
                )
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            "Windows Volume Mixer",
                            style = MaterialTheme.typography.titleMedium,
                            color = if (amoledDimmed) Color.White else MaterialTheme.colorScheme.onSurface
                        )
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
private fun DockTileButton(
    tile: DockTileUi,
    dimmed: Boolean,
    modifier: Modifier,
    onClick: () -> Unit
) {
    val parsedColor = remember(tile.color) {
        runCatching { Color(AndroidColor.parseColor(tile.color)) }.getOrDefault(Color(0xFF4F5DE8))
    }
    Surface(
        modifier = modifier.height(86.dp),
        shape = RoundedCornerShape(20.dp),
        color = if (dimmed) Color(0xFF14151C) else parsedColor.copy(alpha = 0.16f),
        onClick = onClick
    ) {
        Column(
            modifier = Modifier.fillMaxSize().padding(10.dp),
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
                color = MaterialTheme.colorScheme.onSurfaceVariant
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
