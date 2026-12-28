package io.bridgerdroid.app.ui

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
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Usb
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.bridgerdroid.app.BuildConfig
import io.bridgerdroid.app.core.AndroidUpdateInfo
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.IdentityManager
import io.bridgerdroid.app.core.OfflineQueue
import io.bridgerdroid.app.core.UpdateChecker
import io.bridgerdroid.app.core.WakeOnLan
import io.bridgerdroid.app.modules.AudioRelayUiState
import io.bridgerdroid.app.modules.BridgeNotificationListener
import io.bridgerdroid.app.modules.BridgerClipboardAccessibilityService
import io.bridgerdroid.app.service.BridgeForegroundService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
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
            3 -> AboutAndIdentityView(service = service, onBanner = onBanner)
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
                val a11yOk = remember(context, refreshTick, permRefreshSignal) {
                    BridgerClipboardAccessibilityService.isEnabled(context)
                }
                val clipStatus = remember(context, refreshTick, permRefreshSignal) {
                    service?.clipboardModule?.boosterStatus()
                }
                val queuedCount = remember(context, refreshTick) {
                    OfflineQueue.list(context).size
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
                val connAlerts by (service?.connectionAlertsEnabled?.collectAsState() ?: remember { mutableStateOf(true) })
                val relayState by (service?.audioRelayModule?.state?.collectAsState() ?: remember { mutableStateOf(AudioRelayUiState()) })
                val prefs = remember(context) { context.getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE) }
                var wolMac by remember(refreshTick) { mutableStateOf(prefs.getString("pc_mac_address", "").orEmpty()) }
                var wolBcast by remember { mutableStateOf(prefs.getString("pc_wol_broadcast", "255.255.255.255").orEmpty()) }
                val scope = rememberCoroutineScope()
                val clipMgr = LocalClipboardManager.current

                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 36.dp),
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
                                            "Always-Connected Persistent Notification",
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                        Text(
                                            if (!minimizeNotif) "Visible status notification keeps quick actions handy."
                                            else "Minimized silent indicator — sends one alert on connect & one on disconnect.",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Switch(
                                        checked = !minimizeNotif,
                                        onCheckedChange = { service?.setMinimizePersistentNotification(!it) }
                                    )
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
                                        Text(
                                            "Connected / Disconnected Alerts",
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.SemiBold
                                        )
                                        Text(
                                            "One-shot alert on link/drop (also mirrored to PC as confirmation).",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Switch(
                                        checked = connAlerts,
                                        onCheckedChange = { service?.setConnectionAlertsEnabled(it) }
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

                    item(key = "clip_engine_card") {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Auto-Clipboard Engine", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                Text(
                                    "Active: ${clipStatus?.activeEngine ?: "Unknown"}" +
                                        if (queuedCount > 0) " · Offline queue: $queuedCount waiting" else "",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                Text(
                                    "For zero-button Phone → PC sync, either click 'Boost Phone Now' on Desktop (USB ADB READ_LOGS + Overlay) OR enable the optional Accessibility fallback below.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                OutlinedButton(onClick = {
                                    service?.clipboardModule?.openAccessibilitySettingsIntent()?.let {
                                        runCatching { context.startActivity(it) }
                                    }
                                }) {
                                    Text(if (a11yOk) "Accessibility Fallback: ON" else "Enable Accessibility Fallback")
                                }
                            }
                        }
                    }

                    item(key = "wol_card") {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Wake-on-LAN (Ethernet PC)", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                Text(
                                    "PC MAC auto-fills on first pair. Also available as a 'Wake PC' Quick Settings tile.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                OutlinedTextField(
                                    value = wolMac,
                                    onValueChange = {
                                        wolMac = it
                                        prefs.edit().putString("pc_mac_address", it.trim()).apply()
                                    },
                                    label = { Text("PC MAC Address") },
                                    placeholder = { Text("AA:BB:CC:DD:EE:FF") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                OutlinedTextField(
                                    value = wolBcast,
                                    onValueChange = {
                                        wolBcast = it
                                        prefs.edit().putString("pc_wol_broadcast", it.trim()).apply()
                                    },
                                    label = { Text("Broadcast IP") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Button(
                                    onClick = {
                                        scope.launch(Dispatchers.IO) {
                                            val res = WakeOnLan.sendMagicPacket(wolMac, wolBcast)
                                            launch(Dispatchers.Main) {
                                                onBanner(if (res.isSuccess) "Magic packet sent to $wolMac!" else "WoL failed: ${res.exceptionOrNull()?.message}")
                                            }
                                        }
                                    },
                                    enabled = wolMac.isNotBlank()
                                ) {
                                    Text("Wake PC Now")
                                }
                            }
                        }
                    }

                    item(key = "audiorelay_card") {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    if (relayState.active) "PC Audio → Phone (Streaming ${relayState.sampleRateHz / 1000} kHz)"
                                    else "PC Audio → Phone Headphone Bridge",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    "Toggle start/stop from PC Dock & Audio. Packets rx: ${relayState.packetsReceived}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("Volume ${(relayState.volume * 100).toInt()}%", style = MaterialTheme.typography.bodySmall)
                                    Switch(
                                        checked = !relayState.muted,
                                        onCheckedChange = { service?.audioRelayModule?.setMuted(!it) }
                                    )
                                }
                                Slider(
                                    value = relayState.volume,
                                    onValueChange = { service?.audioRelayModule?.setVolume(it) },
                                    valueRange = 0f..1.5f,
                                    track = { st -> SliderDefaults.Track(sliderState = st, drawStopIndicator = {}, thumbTrackGapSize = 4.dp) }
                                )
                                Text("Latency Buffer: ${relayState.bufferMs} ms", style = MaterialTheme.typography.bodySmall)
                                Slider(
                                    value = relayState.bufferMs.toFloat(),
                                    onValueChange = { service?.audioRelayModule?.setBufferMs(it.toInt()) },
                                    valueRange = 40f..300f,
                                    track = { st -> SliderDefaults.Track(sliderState = st, drawStopIndicator = {}, thumbTrackGapSize = 4.dp) }
                                )
                            }
                        }
                    }

                    item(key = "termux_card") {
                        val tok = remember(service) { service?.termuxBridge?.localToken.orEmpty() }
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(22.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Termux Power-User CLI Hook", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                Text(
                                    "POST to http://127.0.0.1:53319/notify or /clipboard with Bearer token:",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                if (tok.isNotBlank()) {
                                    val curl = "curl -H \"Authorization: Bearer $tok\" -X POST http://127.0.0.1:53319/notify -d '{\"title\":\"Termux\",\"text\":\"Build done!\"}'"
                                    Text(curl, fontFamily = FontFamily.Monospace, style = MaterialTheme.typography.labelSmall)
                                    OutlinedButton(onClick = {
                                        clipMgr.setText(AnnotatedString(curl))
                                        onBanner("Copied Termux curl command!")
                                    }) { Text("Copy curl Snippet") }
                                }
                            }
                        }
                    }

                    // Collapsible setup/permissions section redesigned to match M3 surfaceContainer
                    item(key = "perms_header") {
                        val badgeBg = if (allCoreHealthy) Color(0xFF0E2A20) else MaterialTheme.colorScheme.secondaryContainer
                        val badgeTint = if (allCoreHealthy) Color(0xFF6EE7B7) else MaterialTheme.colorScheme.onSecondaryContainer
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { permsExpanded = !permsExpanded },
                            shape = RoundedCornerShape(20.dp),
                            border = BorderStroke(
                                1.dp,
                                if (allCoreHealthy) Color(0xFF1F543F) else MaterialTheme.colorScheme.outlineVariant
                            ),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = badgeBg,
                                    modifier = Modifier.size(40.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            if (allCoreHealthy) Icons.Default.CheckCircle else Icons.Default.WarningAmber,
                                            contentDescription = null,
                                            tint = badgeTint,
                                            modifier = Modifier.size(22.dp)
                                        )
                                    }
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        if (allCoreHealthy) "All Permissions Healthy"
                                        else "Permissions & Setup",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                    Text(
                                        if (permsExpanded) "$healthyCount/8 active · Tap to collapse"
                                        else "$healthyCount/8 active · Review permissions or run USB boost",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Icon(
                                    if (permsExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }

                    item(key = "perms_body") {
                        AnimatedVisibility(visible = permsExpanded) {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Card(
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(20.dp),
                                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerHigh)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        Icon(
                                            Icons.Default.Usb,
                                            contentDescription = null,
                                            tint = MaterialTheme.colorScheme.primary,
                                            modifier = Modifier.size(20.dp)
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text("Run USB Permission Boost", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                                            Text(
                                                "Connect USB or ADB Wi-Fi, then click 'Boost Phone Now' in Desktop → Health & Logs to grant READ_LOGS & Overlay in 1 click.",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                    }
                                }
                                HealthRowCard(
                                    title = "Always-On & Boot Auto-Start",
                                    description = "Auto-starts on phone reboot and prevents Samsung One UI from sleeping BridgerDroid.",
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
private fun AboutAndIdentityView(service: BridgeForegroundService?, onBanner: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipMgr = LocalClipboardManager.current
    val trusted = remember(service) { service?.identity?.listTrustedPeers().orEmpty() }
    val prefs = remember(context) { context.getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE) }
    var autoUpdateOn by remember { mutableStateOf(prefs.getBoolean("auto_update_check", true)) }
    var telemetryOn by remember { mutableStateOf(prefs.getBoolean("telemetry_checkin_enabled", true)) }
    var showPreviewUrl by remember { mutableStateOf(false) }
    var showFeedbackDialog by remember { mutableStateOf(false) }
    var fbCat by remember { mutableStateOf("bug") }
    var fbMsg by remember { mutableStateOf("") }
    var fbContact by remember { mutableStateOf("") }
    var fbSending by remember { mutableStateOf(false) }
    var updateInfo by remember { mutableStateOf<AndroidUpdateInfo?>(null) }
    var checking by remember { mutableStateOf(false) }

    if (showFeedbackDialog) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { if (!fbSending) showFeedbackDialog = false },
            title = { Text("Quick Feedback (BridgerBase)") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        listOf("bug", "crash", "feature", "praise").forEach { c ->
                            FilterChip(
                                selected = fbCat == c,
                                onClick = { fbCat = c },
                                label = { Text(c.replaceFirstChar { it.uppercase() }) }
                            )
                        }
                    }
                    OutlinedTextField(
                        value = fbMsg,
                        onValueChange = { fbMsg = it.take(12000) },
                        label = { Text("What happened or idea?") },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = fbContact,
                        onValueChange = { fbContact = it.take(200) },
                        label = { Text("Optional reply contact") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !fbSending && fbMsg.isNotBlank(),
                    onClick = {
                        fbSending = true
                        scope.launch {
                            val res = UpdateChecker.submitFeedback(context, fbCat, fbMsg, fbContact)
                            fbSending = false
                            res.fold(
                                onSuccess = { id ->
                                    showFeedbackDialog = false
                                    fbMsg = ""
                                    onBanner("Sent #$id to BridgerBase — thank you!")
                                },
                                onFailure = { e -> onBanner("Failed: ${e.message}") }
                            )
                        }
                    }
                ) { Text(if (fbSending) "Sending..." else "Send") }
            },
            dismissButton = {
                TextButton(enabled = !fbSending, onClick = { showFeedbackDialog = false }) { Text("Cancel") }
            }
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "credits") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)
            ) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        "BridgerDroid v${BuildConfig.VERSION_NAME}",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                    Text(
                        "Created by Shreyansh Mishra · MIT Open Source",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                    Text(
                        "Help & Feedback: sensegamein@gmail.com",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(UpdateChecker.COMMUNITY_HUB_URL)))
                            }
                        }) { Text("BridgerBase", maxLines = 1) }
                        OutlinedButton(onClick = { showFeedbackDialog = true }) { Text("Quick Feedback", maxLines = 1) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick = {
                            runCatching {
                                context.startActivity(
                                    Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:sensegamein@gmail.com"))
                                        .putExtra(Intent.EXTRA_SUBJECT, "BridgerDroid v${BuildConfig.VERSION_NAME} Feedback")
                                )
                            }.onFailure { onBanner("No email app found — copied email instead.") }
                        }) { Text("Email Creator") }
                        TextButton(onClick = {
                            clipMgr.setText(AnnotatedString("sensegamein@gmail.com"))
                            onBanner("Copied sensegamein@gmail.com")
                        }) { Text("Copy Email") }
                    }
                }
            }
        }
        item(key = "updates") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Updates & Zero-PII Check-In", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Automatic update check", style = MaterialTheme.typography.bodySmall)
                        Switch(
                            checked = autoUpdateOn,
                            onCheckedChange = {
                                autoUpdateOn = it
                                prefs.edit().putBoolean("auto_update_check", it).apply()
                            }
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                                "Anonymous daily count",
                                style = MaterialTheme.typography.bodySmall,
                                color = if (autoUpdateOn) MaterialTheme.colorScheme.onSurface
                                else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.55f)
                            )
                            Text(
                                if (autoUpdateOn) "Zero IP, zero ID, zero cookies. OFF = 0 bytes sent to BridgerBase."
                                else "Turn on Automatic update check to enable anonymous daily count.",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = if (autoUpdateOn) 1f else 0.6f)
                            )
                        }
                        Switch(
                            checked = autoUpdateOn && telemetryOn,
                            enabled = autoUpdateOn,
                            onCheckedChange = {
                                telemetryOn = it
                                prefs.edit().putBoolean("telemetry_checkin_enabled", it).apply()
                            }
                        )
                    }
                    TextButton(onClick = { showPreviewUrl = !showPreviewUrl }) {
                        Text(if (showPreviewUrl) "Hide Exact Request" else "Inspect Exact Request")
                    }
                    if (showPreviewUrl) {
                        Text(
                            "GET ${UpdateChecker.previewCheckUrl(context)}",
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                    updateInfo?.let { info ->
                        Text(
                            when {
                                info.error != null -> "Check failed: ${info.error}"
                                info.updateAvailable -> "Update available: v${info.latestVersion} (installed v${info.currentVersion})"
                                else -> "You are up to date (v${info.currentVersion})."
                            },
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            enabled = !checking,
                            onClick = {
                                checking = true
                                scope.launch {
                                    updateInfo = UpdateChecker.checkLatest(context, force = true)
                                    checking = false
                                }
                            }
                        ) { Text(if (checking) "Checking..." else "Check for Updates") }
                        OutlinedButton(onClick = {
                            val url = updateInfo?.releaseUrl ?: "https://github.com/SenseGamein1/BridgerDroid/releases/latest"
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                        }) { Text("Open Releases") }
                    }
                }
            }
        }
        item(key = "id") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        IdentityManager.friendlyDeviceName(service?.identity?.deviceName),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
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
    val dotColor = if (ok) Color(0xFF34D399) else MaterialTheme.colorScheme.error
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                Text(
                    description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.padding(top = 2.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(dotColor)
                    )
                    Text(
                        if (ok) "Ready" else "Action needed",
                        style = MaterialTheme.typography.labelSmall,
                        color = if (ok) Color(0xFF6EE7B7) else MaterialTheme.colorScheme.error
                    )
                }
            }
            if (ok) {
                FilledTonalButton(onClick = onAction) {
                    Text(actionLabel, maxLines = 1)
                }
            } else {
                Button(onClick = onAction) {
                    Text(actionLabel, maxLines = 1)
                }
            }
        }
    }
}
