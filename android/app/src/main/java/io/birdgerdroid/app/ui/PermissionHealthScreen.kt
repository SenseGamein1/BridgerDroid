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
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import io.birdgerdroid.app.core.DiagnosticsLog
import io.birdgerdroid.app.modules.BridgeNotificationListener
import io.birdgerdroid.app.service.BridgeForegroundService

@SuppressLint("BatteryLife")
@Composable
fun PermissionHealthScreen(
    service: BridgeForegroundService?,
    onRequestCamera: () -> Unit,
    onRequestNotifications: () -> Unit,
    onBanner: (String) -> Unit
) {
    val context = LocalContext.current
    var subTab by remember { mutableIntStateOf(0) } // 0=Health, 1=Clipboard, 2=Logs, 3=Settings

    val mediaLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { res ->
        val ok = res.values.any { it }
        onBanner(if (ok) "Gallery permission granted!" else "Gallery permission denied.")
    }

    val commsLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { res ->
        val grantedCount = res.values.count { it }
        onBanner("Granted $grantedCount/${res.size} Calls/SMS permission(s).")
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            listOf("Health", "Clipboard", "Logs", "About").forEachIndexed { idx, label ->
                FilterChip(
                    selected = subTab == idx,
                    onClick = { subTab = idx },
                    label = { Text(label) }
                )
            }
        }

        when (subTab) {
            1 -> ClipboardScreen(service = service, onBanner = onBanner)
            2 -> EmbeddedLogsView()
            3 -> AboutAndIdentityView(service = service)
            else -> {
                val batteryUnrestricted = remember(context, subTab) {
                    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
                    pm.isIgnoringBatteryOptimizations(context.packageName)
                }
                val listenerOk = remember(context, subTab) {
                    BridgeNotificationListener.isEnabled(context)
                }
                val mediaOk = remember(context, subTab) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED
                    } else {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                    }
                }
                val smsOk = remember(context, subTab) {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
                }
                val cameraOk = remember(context, subTab) {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                }
                val notifOk = remember(context, subTab) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
                    } else true
                }

                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    item(key = "battery") {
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
                    }

                    item(key = "listener") {
                        HealthRowCard(
                            title = "ALL Notifications & OTP Listener",
                            description = "Required to mirror every notification (including Android System & One UI) + OTP auto-type.",
                            ok = listenerOk,
                            actionLabel = if (listenerOk) "Enabled" else "Enable",
                            onAction = { context.startActivity(BridgeNotificationListener.openSettingsIntent()) }
                        )
                    }

                    item(key = "gallery_perm") {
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
                    }

                    item(key = "comms_perm") {
                        HealthRowCard(
                            title = "Calls & SMS Hub",
                            description = "Enables incoming call auto-pause for PC music & SMS reading/sending from Windows.",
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
                    }

                    item(key = "notif_perm") {
                        HealthRowCard(
                            title = "Foreground Notification Permission",
                            description = "Shows the lean always-on status bar notification on Android 13+.",
                            ok = notifOk,
                            actionLabel = if (notifOk) "Granted" else "Grant",
                            onAction = onRequestNotifications
                        )
                    }

                    item(key = "cam_perm") {
                        HealthRowCard(
                            title = "Camera (QR & Webcam)",
                            description = "Used locally for pairing QR scan & virtual webcam.",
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
