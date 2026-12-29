package io.bridgerdroid.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.bridgerdroid.app.modules.AndroidClipItem
import io.bridgerdroid.app.modules.OtpParser
import io.bridgerdroid.app.service.BridgeForegroundService

@Composable
fun ClipboardScreen(
    service: BridgeForegroundService?,
    onBanner: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    val history by (service?.clipboardModule?.history?.collectAsState() ?: remember {
        mutableStateOf(emptyList())
    })
    val engineLabel by (service?.clipboardModule?.engineLabel?.collectAsState() ?: remember {
        mutableStateOf("Ready")
    })
    val autoSyncOn by (service?.clipboardModule?.autoSyncEnabled?.collectAsState() ?: remember { mutableStateOf(true) })
    val syncImagesOn by (service?.clipboardModule?.syncImagesEnabled?.collectAsState() ?: remember { mutableStateOf(true) })
    val maxImgMb by (service?.clipboardModule?.maxImageMb?.collectAsState() ?: remember { mutableStateOf(4) })
    val syncToastOn by (service?.clipboardModule?.syncToastEnabled?.collectAsState() ?: remember { mutableStateOf(true) })
    var search by remember { mutableStateOf("") }
    var draftText by remember { mutableStateOf("") }
    var markSensitive by remember { mutableStateOf(false) }

    val filtered = remember(history, search) {
        if (search.isBlank()) history
        else history.filter { it.text.contains(search, ignoreCase = true) }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "composer") {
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
                    Text(
                        "Clipboard & OTP Bridge",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        "Engine: $engineLabel · Copies only (never fires on keystrokes). 100% local LAN/USB.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Auto-sync on copy", style = MaterialTheme.typography.bodySmall)
                        Switch(checked = autoSyncOn, onCheckedChange = { service?.clipboardModule?.setAutoSyncEnabled(it) })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Sync copied images (downscales >1600px)", style = MaterialTheme.typography.bodySmall)
                        Switch(checked = syncImagesOn, onCheckedChange = { service?.clipboardModule?.setSyncImagesEnabled(it) })
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Confirm toast when copied to PC", style = MaterialTheme.typography.bodySmall)
                        Switch(checked = syncToastOn, onCheckedChange = { service?.clipboardModule?.setSyncToastEnabled(it) })
                    }
                    if (syncImagesOn) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf(2, 4, 8).forEach { mb ->
                                FilterChip(
                                    selected = maxImgMb == mb,
                                    onClick = { service?.clipboardModule?.setMaxImageMb(mb) },
                                    label = { Text("Max ${mb} MB", maxLines = 1) }
                                )
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = {
                            val ok = service?.clipboardModule?.pushCurrentClipboard(scope) == true
                            onBanner(
                                if (ok) "Sent phone clipboard to PC"
                                else "Clipboard empty or blocked in background — paste below or run ADB Booster on PC"
                            )
                        }) {
                            Text("Push Clipboard")
                        }
                        OutlinedButton(onClick = {
                            val sample = OtpParser.ParsedOtp(
                                code = "482910",
                                sender = "Test OTP",
                                preview = "Your BridgerDroid test OTP is 482910"
                            )
                            service?.clipboardModule?.sendOtpAlert(scope, sample)
                            onBanner("Sent test OTP 482910 to PC (press Ctrl+Shift+V on PC to auto-type!)")
                        }) {
                            Text("Test OTP")
                        }
                    }

                    OutlinedTextField(
                        value = draftText,
                        onValueChange = { draftText = it },
                        label = { Text("Send text or link to PC") },
                        modifier = Modifier.fillMaxWidth(),
                        maxLines = 3
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Switch(
                                checked = markSensitive,
                                onCheckedChange = { markSensitive = it }
                            )
                            Text("Sensitive (60s expiry)", style = MaterialTheme.typography.bodySmall)
                        }
                        Button(
                            enabled = draftText.isNotBlank(),
                            onClick = {
                                val ok = service?.clipboardModule?.pushText(
                                    scope,
                                    draftText.trim(),
                                    sensitive = markSensitive
                                ) == true
                                if (ok) {
                                    draftText = ""
                                    onBanner("Sent text to PC clipboard")
                                } else {
                                    onBanner("PC is not connected yet")
                                }
                            }
                        ) {
                            Icon(Icons.AutoMirrored.Filled.Send, contentDescription = null)
                            Text(" Send", modifier = Modifier.padding(start = 4.dp))
                        }
                    }
                }
            }
        }

        item(key = "search") {
            OutlinedTextField(
                value = search,
                onValueChange = { search = it },
                label = { Text("Search clipboard history (${filtered.size})") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        }

        if (filtered.isEmpty()) {
            item(key = "empty") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = MaterialTheme.colorScheme.surfaceContainerLow
                    )
                ) {
                    Text(
                        "No clipboard history yet. Copy text on PC or tap Push Clipboard above.",
                        modifier = Modifier.padding(16.dp),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        } else {
            items(filtered, key = { it.id }, contentType = { "clip_item" }) { item ->
                ClipHistoryCard(
                    item = item,
                    onCopy = {
                        service?.clipboardModule?.copyToLocal(item)
                        val connected = service?.session?.state?.value?.connected == true
                        onBanner(
                            if (connected) "Copied to clipboard — you can paste it on your connected PC"
                            else "Copied to phone clipboard"
                        )
                    },
                    onPin = { service?.clipboardModule?.togglePin(item.id) },
                    onDelete = { service?.clipboardModule?.deleteItem(item.id) }
                )
            }
        }
    }
}

@Composable
private fun ClipHistoryCard(
    item: AndroidClipItem,
    onCopy: () -> Unit,
    onPin: () -> Unit,
    onDelete: () -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (item.pinned) {
                MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f)
            } else {
                MaterialTheme.colorScheme.surfaceContainerLow
            }
        )
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                item.text,
                maxLines = 4,
                style = MaterialTheme.typography.bodyMedium
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    buildString {
                        append(if (item.source == "pc") "From PC" else "From Phone")
                        if (item.isSensitive) append(" · Sensitive (60s)")
                        if (item.pinned) append(" · Pinned")
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary
                )
                Row {
                    IconButton(onClick = onCopy) {
                        Icon(Icons.Default.ContentCopy, contentDescription = "Copy")
                    }
                    IconButton(onClick = onPin) {
                        Icon(
                            Icons.Default.PushPin,
                            contentDescription = "Pin",
                            tint = if (item.pinned) MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    IconButton(onClick = onDelete) {
                        Icon(Icons.Default.Delete, contentDescription = "Delete")
                    }
                }
            }
        }
    }
}
