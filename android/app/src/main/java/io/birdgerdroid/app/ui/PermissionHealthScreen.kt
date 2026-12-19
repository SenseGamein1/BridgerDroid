package io.birdgerdroid.app.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.birdgerdroid.app.core.DiagnosticsLog
import io.birdgerdroid.app.modules.BridgeNotificationListener
import io.birdgerdroid.app.service.BridgeForegroundService

@SuppressLint("BatteryLife")
@Composable
fun PermissionHealthScreen(
    service: BridgeForegroundService?,
    subTab: Int,
    permRefreshSignal: Int,
    onSubTabChange: (Int) -> Unit,
    onRequestCamera: () -> Unit,
    onRequestNotifications: () -> Unit,
    onBanner: (String) -> Unit
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var refreshTick by remember { mutableIntStateOf(0) }

    // Always re-evaluate permissions whenever the user returns from system settings or dialogs!
    DisposableEffect(lifecycleOwner) {
        val obs = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                refreshTick++
            }
        }
        lifecycleOwner.lifecycle.addObserver(obs)
        onDispose { lifecycleOwner.lifecycle.removeObserver(obs) }
    }

    val mediaLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { res ->
        refreshTick++
        onBanner(if (res.values.any { it }) "Gallery permission granted!" else "Gallery permission denied.")
    }

    val commsLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { res ->
        refreshTick++
        onBanner("Granted ${res.values.count { it }}/${res.size} Calls/SMS permission(s).")
    }

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { ok ->
        refreshTick++
        onBanner(if (ok) "Microphone permission granted!" else "Microphone permission denied.")
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf("Settings", "Clipboard", "Logs", "About").forEachIndexed { idx, label ->
                FilterChip(
                    selected = subTab == idx,
                    onClick = { onSubTabChange(idx) },
                    label = { Text(label) }
                )
            }
        }

        when (subTab) {
            1 -> ClipboardScreen(service = service, onBanner = onBanner)
            2 -> EmbeddedLogsView()
            3 -> AboutAndIdentityView(service = service)
            else -> {
                val batteryUnrestricted = remember(context, refreshTick, permRefreshSignal) {
                    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
                    pm.isIgnoringBatteryOptimizations(context.packageName)
                }
                val listenerOk = remember(context, refreshTick, permRefreshSignal) {
                    BridgeNotificationListener.isEnabled(context)
                }
                val mediaOk = remember(context, refreshTick, permRefreshSignal) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED
                    } else {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                    }
                }
                val smsOk = remember(context, refreshTick, permRefreshSignal) {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
                }
                val cameraOk = remember(context, refreshTick, permRefreshSignal) {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                }
                val micOk = remember(context, refreshTick, permRefreshSignal) {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                }
                val overlayOk = remember(context, refreshTick, permRefreshSignal) {
                    Settings.canDrawOverlays(context)
                }
                val notifOk = remember(context, refreshTick, permRefreshSignal) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
                    } else true
                }

                val healthyCount = listOf(batteryUnrestricted, listenerOk, mediaOk, smsOk, cameraOk, micOk, notifOk, overlayOk).count { it }
                val allCoreHealthy = batteryUnrestricted && listenerOk && mediaOk && notifOk
                var permsExpanded by remember(allCoreHealthy) { mutableStateOf(!allCoreHealthy) }
                val minimizeNotif by (service?.minimizeNotif?.collectAsState() ?: remember { mutableStateOf(false) })

                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    item(key = "notif_pref_card") {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
                                        Text(
                                            "Minimize Persistent Notification",
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                        Text(
                                            "Collapses the connected indicator to silent minimal mode while staying alive in the background.",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Switch(
                                        checked = minimizeNotif,
                                        onCheckedChange = { service?.setMinimizePersistentNotification(it) }
                                    )
                                }
                                OutlinedButton(onClick = {
                                    service?.openPersistentNotifChannelSettings(context)
                                }) {
                                    Text("Hide Notification in Android Settings")
                                }
                            }
                        }
                    }

                    // Collapsible setup/permissions section so it stays out of the way once configured!
                    item(key = "perms_header") {
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { permsExpanded = !permsExpanded },
                            shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(
                                containerColor = if (healthyCount == 8) MaterialTheme.colorScheme.surfaceContainerLow
                                else MaterialTheme.colorScheme.primaryContainer
                            )
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        if (healthyCount == 8) "Permissions & Setup (All Healthy ✓)"
                                        else "Permissions & Setup ($healthyCount/8 Enabled)",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        if (permsExpanded) "Tap to collapse"
                                        else "Tap to review Camera, Overlay, Gallery, Notifications & Battery",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Icon(
                                    if (permsExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                    contentDescription = null
                                )
                            }
                        }
                    }

                    item(key = "perms_body") {
                        AnimatedVisibility(visible = permsExpanded) {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                HealthRowCard(
                                    title = "Always-On & Boot Auto-Start",
                                    description = "Auto-starts on phone reboot and prevents Samsung One UI from sleeping BirdgerDroid.",
                                    ok = batteryUnrestricted,
                                    actionLabel = if (batteryUnrestricted) "Settings" else "Allow",
                                    onAction = {
                                        val intent = if (!batteryUnrestricted) {
                                            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                                                data = Uri.parse("package:${context.packageName}")
                                            }
                                        } else {
                                            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                                data = Uri.parse("package:${context.packageName}")
                                            }
                                        }
                                        context.startActivity(intent)
                                    }
                                )
                                HealthRowCard(
                                    title = "ALL Notifications & OTP Listener",
                                    description = "Mirrors every notification (incl. Android System & Termux) with real icons & images.",
                                    ok = listenerOk,
                                    actionLabel = if (listenerOk) "Enabled" else "Enable",
                                    onAction = { context.startActivity(BridgeNotificationListener.openSettingsIntent()) }
                                )
                                HealthRowCard(
                                    title = "Seamless Background Clipboard (Overlay)",
                                    description = "Lets Phone → PC clipboard auto-sync seamlessly in the background without pressing Push.",
                                    ok = overlayOk,
                                    actionLabel = if (overlayOk) "Allowed" else "Allow",
                                    onAction = {
                                        context.startActivity(
                                            Intent(
                                                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                                Uri.parse("package:${context.packageName}")
                                            )
                                        )
                                    }
                                )
                                HealthRowCard(
                                    title = "Photos & Videos (Native Gallery)",
                                    description = "Lets Desktop browse your MediaStore albums & grab instant screenshots.",
                                    ok = mediaOk,
                                    actionLabel = if (mediaOk) "Granted" else "Grant",
                                    onAction = {
                                        val perms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                            arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
                                        } else {
                                            arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
                                        }
                                        mediaLauncher.launch(perms)
                                    }
                                )
                                HealthRowCard(
                                    title = "Calls & SMS Hub",
                                    description = "Enables incoming call auto-pause for PC music & SMS reading/sending.",
                                    ok = smsOk,
                                    actionLabel = if (smsOk) "Granted" else "Grant",
                                    onAction = {
                                        commsLauncher.launch(
                                            arrayOf(
                                                Manifest.permission.READ_PHONE_STATE,
                                                Manifest.permission.READ_SMS,
                                                Manifest.permission.SEND_SMS
                                            )
                                        )
                                    }
                                )
                                HealthRowCard(
                                    title = "Microphone (Mic-Only Mode)",
                                    description = "Streams phone mic audio to PC without opening the camera.",
                                    ok = micOk,
                                    actionLabel = if (micOk) "Granted" else "Grant",
                                    onAction = { micLauncher.launch(Manifest.permission.RECORD_AUDIO) }
                                )
                                HealthRowCard(
                                    title = "Foreground Notification Permission",
                                    description = "Required on Android 13+ for reverse PC→Phone alerts and service health.",
                                    ok = notifOk,
                                    actionLabel = if (notifOk) "Granted" else "Grant",
                                    onAction = onRequestNotifications
                                )
                                HealthRowCard(
                                    title = "Camera (QR & Webcam)",
                                    description = "Used locally for pairing QR scan & webcam.",
                                    ok = cameraOk,
                                    actionLabel = if (cameraOk) "Granted" else "Grant",
                                    onAction = onRequestCamera
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmbeddedLogsView() {
    val logs by DiagnosticsLog.entries.collectAsState()
    val reversed = remember(logs) { logs.asReversed() }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Live Diagnostics (${logs.size})", style = MaterialTheme.typography.titleMedium)
            TextButton(onClick = { DiagnosticsLog.clear() }) { Text("Clear") }
        }
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            items(reversed, key = { it.id }, contentType = { "log_row" }) { item ->
                Text(
                    "${item.timestamp} [${item.level}] ${item.component}: ${item.message}",
                    fontFamily = FontFamily.Monospace,
                    style = MaterialTheme.typography.bodySmall
                )
            }
        }
    }
}

@Composable
private fun AboutAndIdentityView(service: BridgeForegroundService?) {
    val trusted = remember(service) { service?.identity?.listTrustedPeers().orEmpty() }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "id") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(service?.identity?.deviceName ?: "Android Device", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "TLS SPKI: ${service?.identity?.spkiSha256?.take(32).orEmpty()}...",
                        fontFamily = FontFamily.Monospace,
                        style = MaterialTheme.typography.bodySmall
                    )
                    Text(
                        "LAN pairing requires a valid 6-digit PIN or QR code with TLS 1.3 pinned ECDSA P-256 certs.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
        items(trusted, key = { it.deviceId }) { host ->
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(host.deviceName)
                        Text(host.lastIp.ifBlank { "USB / Dynamic" }, style = MaterialTheme.typography.bodySmall)
                    }
                    TextButton(onClick = { service?.identity?.removePeer(host.deviceId) }) {
                        Text("Unpair")
                    }
                }
            }
        }
    }
}

@Composable
private fun HealthRowCard(
    title: String,
    description: String,
    ok: Boolean,
    actionLabel: String,
    onAction: () -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                Text(title, style = MaterialTheme.typography.titleSmall)
                Text(
                    description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    if (ok) "Status: Healthy" else "Status: Action Needed",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (ok) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
                )
            }
            Button(onClick = onAction) {
                Text(actionLabel)
            }
        }
    }
}
