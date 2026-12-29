package io.bridgerdroid.app.ui

import android.view.HapticFeedbackConstants
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.service.FeatureModuleInfo

private val FEATURE_CATEGORIES = listOf("All", "Sync", "Control", "Media")

private fun categoryForModule(key: String): Int = when (key) {
    "clipboard", "otp_bridge", "notifications", "calls_sms", "gallery" -> 1
    "pc_dock", "peripherals", "termux_hooks" -> 2
    "mic_only", "audio_relay", "virtual_camera", "screen_mirror" -> 3
    else -> 0
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FeaturesScreen(
    service: BridgeForegroundService?,
    onOpenDock: () -> Unit,
    onOpenTrackpad: () -> Unit,
    onOpenClipboard: () -> Unit,
    onOpenHealth: () -> Unit
) {
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    var categoryIdx by remember { mutableIntStateOf(0) }
    val states by (service?.moduleManager?.states?.collectAsState() ?: remember {
        mutableStateOf(emptyMap())
    })
    val descriptors = remember(service, states) {
        service?.moduleManager?.descriptors(states).orEmpty()
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    "Features & Modules",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    "Disabled modules stay unloaded in RAM.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                FEATURE_CATEGORIES.forEachIndexed { idx, label ->
                    SegmentedButton(
                        selected = categoryIdx == idx,
                        onClick = {
                            view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                            categoryIdx = idx
                        },
                        shape = SegmentedButtonDefaults.itemShape(index = idx, count = FEATURE_CATEGORIES.size),
                        colors = SegmentedButtonDefaults.colors(
                            activeContainerColor = MaterialTheme.colorScheme.primaryContainer,
                            activeContentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            inactiveContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                            inactiveContentColor = MaterialTheme.colorScheme.onSurfaceVariant
                        ),
                        icon = {},
                        label = {
                            Text(
                                label,
                                maxLines = 1,
                                softWrap = false,
                                overflow = TextOverflow.Ellipsis,
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = if (categoryIdx == idx) FontWeight.Bold else FontWeight.Medium
                            )
                        }
                    )
                }
            }
        }

        AnimatedContent(
            targetState = categoryIdx,
            transitionSpec = {
                val dir = if (targetState > initialState) 1 else -1
                (slideInHorizontally(tween(180)) { it / 6 * dir } + fadeIn(tween(180))) togetherWith
                    (slideOutHorizontally(tween(140)) { -it / 6 * dir } + fadeOut(tween(110)))
            },
            label = "feature_cat_switch"
        ) { idx ->
            val filtered = remember(descriptors, idx) {
                if (idx == 0) descriptors else descriptors.filter { categoryForModule(it.key) == idx }
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (idx == 0 || idx == 3) {
                    item(key = "pc_second_screen") {
                        val ctx = androidx.compose.ui.platform.LocalContext.current
                        val clipMgr = androidx.compose.ui.platform.LocalClipboardManager.current
                        val pcScreenUrl by (service?.dockModule?.lastPcScreenUrl?.collectAsState()
                            ?: remember { mutableStateOf<String?>(null) })
                        var waitingForUrl by remember { mutableStateOf(false) }

                        androidx.compose.runtime.LaunchedEffect(pcScreenUrl, waitingForUrl) {
                            val url = pcScreenUrl
                            if (waitingForUrl && !url.isNullOrBlank()) {
                                waitingForUrl = false
                                runCatching {
                                    ctx.startActivity(
                                        android.content.Intent(
                                            android.content.Intent.ACTION_VIEW,
                                            android.net.Uri.parse(url)
                                        )
                                    )
                                }
                            }
                        }

                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    "PC Second Screen",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer
                                )
                                Text(
                                    "Stream your Windows screen onto this phone or tablet browser with touch-to-click — zero virtual driver required.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.88f)
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = {
                                        waitingForUrl = true
                                        service?.dockModule?.triggerTile(
                                            scope,
                                            io.bridgerdroid.app.modules.DockTileUi(
                                                id = "pc_second_screen",
                                                label = "PC Second Screen",
                                                icon = "monitor",
                                                color = "#818CF8",
                                                actionKind = "pc_screen_start",
                                                payload = "{}"
                                            )
                                        )
                                    }) {
                                        Text(if (waitingForUrl) "Opening..." else "Open PC Screen", maxLines = 1)
                                    }
                                    if (!pcScreenUrl.isNullOrBlank()) {
                                        androidx.compose.material3.OutlinedButton(onClick = {
                                            runCatching {
                                                ctx.startActivity(
                                                    android.content.Intent(
                                                        android.content.Intent.ACTION_VIEW,
                                                        android.net.Uri.parse(pcScreenUrl)
                                                    )
                                                )
                                            }
                                        }) {
                                            Text("Re-open", maxLines = 1)
                                        }
                                    }
                                }
                                if (!pcScreenUrl.isNullOrBlank()) {
                                    Text(
                                        pcScreenUrl!!,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSecondaryContainer.copy(alpha = 0.78f),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    androidx.compose.material3.TextButton(onClick = {
                                        clipMgr.setText(androidx.compose.ui.text.AnnotatedString(pcScreenUrl!!))
                                    }) {
                                        Text("Copy Portal Link")
                                    }
                                }
                            }
                        }
                    }
                }
                items(filtered, key = { it.key }, contentType = { "feature_card" }) { info ->
                    val onOpen: (() -> Unit)? = when (info.key) {
                        "clipboard" -> onOpenClipboard
                        "otp_bridge", "notifications", "calls_sms", "gallery" -> onOpenHealth
                        "pc_dock" -> onOpenDock
                        "peripherals", "mic_only", "virtual_camera", "screen_mirror" -> onOpenTrackpad
                        else -> null
                    }
                    FeatureCard(
                        info = info,
                        onToggle = { enabled -> service?.moduleManager?.setModuleEnabled(info.key, enabled) },
                        onOpen = onOpen
                    )
                }
            }
        }
    }
}

@Composable
private fun FeatureCard(
    info: FeatureModuleInfo,
    onToggle: (Boolean) -> Unit,
    onOpen: (() -> Unit)?
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surfaceContainerLow
        )
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    info.title,
                    modifier = Modifier.weight(1f).padding(end = 10.dp),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                Switch(checked = info.enabled, onCheckedChange = onToggle)
            }

            Text(
                info.summary,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(if (info.enabled) Color(0xFF34D399) else MaterialTheme.colorScheme.outline)
                    )
                    Text(
                        if (info.enabled) "Active" else "Unloaded · Zero RAM",
                        style = MaterialTheme.typography.labelLarge,
                        color = if (info.enabled) Color(0xFF6EE7B7) else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (onOpen != null) {
                    Button(onClick = onOpen) {
                        Text(
                            when (info.key) {
                                "notifications", "otp_bridge", "calls_sms", "gallery" -> "Permissions"
                                else -> "Open"
                            },
                            maxLines = 1
                        )
                    }
                }
            }
        }
    }
}
