package io.bridgerdroid.app.ui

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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.service.FeatureModuleInfo

@Composable
fun FeaturesScreen(
    service: BridgeForegroundService?,
    onOpenDock: () -> Unit,
    onOpenTrackpad: () -> Unit,
    onOpenClipboard: () -> Unit,
    onOpenHealth: () -> Unit
) {
    val states by (service?.moduleManager?.states?.collectAsState() ?: remember {
        mutableStateOf(emptyMap())
    })
    val descriptors = remember(service, states) {
        service?.moduleManager?.descriptors(states).orEmpty()
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "feat_header") {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    "Features & Modules",
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    "Toggle any module on/off anytime. Disabled modules stay unloaded in RAM.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        items(descriptors, key = { it.key }, contentType = { "feature_card" }) { info ->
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
                // Clean status dot instead of button-like outlined box!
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
