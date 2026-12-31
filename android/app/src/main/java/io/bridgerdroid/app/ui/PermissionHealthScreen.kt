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
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.bridgerdroid.app.BuildConfig
import io.bridgerdroid.app.core.AndroidUpdateInfo
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.EditionCapabilities
import io.bridgerdroid.app.core.IdentityManager
import io.bridgerdroid.app.core.OfflineQueue
import io.bridgerdroid.app.core.UpdateChecker
import io.bridgerdroid.app.core.WakeOnLan
import io.bridgerdroid.app.modules.AudioRelayUiState
import androidx.compose.material.icons.automirrored.rounded.Assignment
import androidx.compose.material.icons.rounded.ContentPaste
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import io.bridgerdroid.app.ui.components.BridgerSlider
import io.bridgerdroid.app.ui.components.PermissionRowItem
import io.bridgerdroid.app.ui.components.PermissionsHealthCard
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
    DisposableEffect(lifecycleOwner, service) {
        val obs = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                refreshTick++
                service?.reportCapabilitiesNow()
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
        service?.reportCapabilitiesNow()
        onBanner("Granted ${res.values.count { it }}/${res.size} Calls/SMS permission(s).")
    }

    val micLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { ok ->
        refreshTick++
        onBanner(if (ok) "Microphone permission granted!" else "Microphone permission denied.")
    }

    Column(modifier = Modifier.fillMaxSize()) {
        val moreTabs = listOf(
            "Settings" to Icons.Rounded.Settings,
            "Clipboard" to Icons.Rounded.ContentPaste,
            "Logs" to Icons.AutoMirrored.Rounded.Assignment,
            "About" to Icons.Rounded.Info
        )
        SingleChoiceSegmentedButtonRow(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp)
        ) {
            moreTabs.forEachIndexed { idx, (label, icon) ->
                SegmentedButton(
                    selected = subTab == idx,
                    onClick = { onSubTabChange(idx) },
                    shape = SegmentedButtonDefaults.itemShape(index = idx, count = moreTabs.size),
                    colors = SegmentedButtonDefaults.colors(
                        activeContainerColor = MaterialTheme.colorScheme.primaryContainer,
                        activeContentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                        inactiveContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                        inactiveContentColor = MaterialTheme.colorScheme.onSurfaceVariant
                    ),
                    icon = {},
                    label = {
                        Column(
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            Icon(icon, contentDescription = label, modifier = Modifier.size(16.dp))
                            Text(
                                label,
                                maxLines = 1,
                                softWrap = false,
                                overflow = TextOverflow.Ellipsis,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (subTab == idx) FontWeight.Bold else FontWeight.Medium
                            )
                        }
                    }
                )
            }
        }

        AnimatedContent(
            targetState = subTab,
            transitionSpec = {
                val dir = if (targetState > initialState) 1 else -1
                (slideInHorizontally(tween(180)) { it / 6 * dir } + fadeIn(tween(180))) togetherWith
                    (slideOutHorizontally(tween(140)) { -it / 6 * dir } + fadeOut(tween(110)))
            },
            label = "more_sub_switch",
            modifier = Modifier.weight(1f)
        ) { activeSubTab ->
        when (activeSubTab) {
            1 -> ClipboardScreen(service = service, onBanner = onBanner)
            2 -> EmbeddedLogsView()
            3 -> AboutAndIdentityView(service = service, onBanner = onBanner)
            else -> {
                val batteryUnrestricted = remember(context, refreshTick, permRefreshSignal) {
                    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
                    pm.isIgnoringBatteryOptimizations(context.packageName)
                }
                val dndPolicyOk = remember(context, refreshTick, permRefreshSignal) {
                    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
                    nm.isNotificationPolicyAccessGranted
                }
                val listenerOk = remember(context, refreshTick, permRefreshSignal) {
                    EditionCapabilities.isNotificationListenerEnabled(context)
                }
                val mediaOk = remember(context, refreshTick, permRefreshSignal) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED
                    } else {
                        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                    }
                }
                val smsOk = remember(context, refreshTick, permRefreshSignal) {
                    EditionCapabilities.hasSmsPermission(context)
                }
                val cameraOk = remember(context, refreshTick, permRefreshSignal) {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                }
                val micOk = remember(context, refreshTick, permRefreshSignal) {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                }
                val overlayOk = remember(context, refreshTick, permRefreshSignal) {
                    EditionCapabilities.canDrawOverlays(context)
                }
                val a11yOk = remember(context, refreshTick, permRefreshSignal) {
                    EditionCapabilities.isAccessibilityEnabled(context)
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

                val healthyCount = if (BuildConfig.IS_FULL_EDITION) {
                    listOf(batteryUnrestricted, listenerOk, mediaOk, smsOk, cameraOk, micOk, notifOk, overlayOk).count { it }
                } else {
                    listOf(batteryUnrestricted, mediaOk, cameraOk, micOk, notifOk).count { it }
                }
                val allCoreHealthy = batteryUnrestricted && mediaOk && notifOk && (!BuildConfig.IS_FULL_EDITION || listenerOk)
                var permsExpanded by remember(allCoreHealthy) { mutableStateOf(!allCoreHealthy) }
                val minimizeNotif by (service?.minimizeNotif?.collectAsState() ?: remember { mutableStateOf(false) })
                val connAlerts by (service?.connectionAlertsEnabled?.collectAsState() ?: remember { mutableStateOf(true) })
                val sessionState by (service?.session?.state?.collectAsState() ?: remember { mutableStateOf(io.bridgerdroid.app.core.SessionState()) })
                val relayState by (service?.audioRelayModule?.state?.collectAsState() ?: remember { mutableStateOf(AudioRelayUiState()) })
                val prefs = remember(context) { context.getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE) }
                var wolMac by remember(refreshTick) { mutableStateOf(prefs.getString("pc_mac_address", "").orEmpty()) }
                var wolBcast by remember { mutableStateOf(prefs.getString("pc_wol_broadcast", "255.255.255.255").orEmpty()) }
                val termuxEnabled = remember(service, refreshTick) {
                    service?.moduleManager?.isEnabled("termux_hooks") == true
                }
                val scope = rememberCoroutineScope()
                val clipMgr = LocalClipboardManager.current

                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 36.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (!BuildConfig.IS_FULL_EDITION) {
                        item(key = "edition_pill") {
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = MaterialTheme.colorScheme.secondaryContainer
                            ) {
                                Text(
                                    "Standard Edition (Play-Protect Clean)",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                                    fontWeight = FontWeight.Medium,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }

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
                                    if (BuildConfig.IS_FULL_EDITION) {
                                        "For zero-button Phone → PC sync, click 'Boost Phone Now' on Desktop over USB OR enable the optional Accessibility fallback below."
                                    } else {
                                        "Standard Edition uses manual Push, the Quick Settings tile, or Android Share Sheet with zero restricted permissions."
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                if (BuildConfig.IS_FULL_EDITION) {
                                    OutlinedButton(onClick = {
                                        service?.clipboardModule?.openAccessibilitySettingsIntent()?.let {
                                            runCatching { context.startActivity(it) }
                                        }
                                    }) {
                                        Text(if (a11yOk) "Accessibility Fallback: ON" else "Enable Accessibility Fallback")
                                    }
                                    if (!a11yOk || !listenerOk) {
                                        Surface(
                                            shape = RoundedCornerShape(14.dp),
                                            color = MaterialTheme.colorScheme.surfaceContainerHigh
                                        ) {
                                            Column(
                                                modifier = Modifier.fillMaxWidth().padding(12.dp),
                                                verticalArrangement = Arrangement.spacedBy(5.dp)
                                            ) {
                                                Text(
                                                    "Seeing \"Restricted setting\" on Android 13+?",
                                                    style = MaterialTheme.typography.labelLarge,
                                                    fontWeight = FontWeight.SemiBold
                                                )
                                                Text(
                                                    "Android locks Accessibility & Notification access for every sideloaded APK (not Play Store). Unlock in 3 taps:\n1. Tap Open App Info below\n2. Tap ⋮ (top-right corner)\n3. Tap \"Allow restricted settings\"\nOr install the Standard Edition APK if you don't need mirroring or auto-clipboard.",
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                                )
                                                OutlinedButton(onClick = {
                                                    runCatching {
                                                        context.startActivity(
                                                            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                                                data = Uri.parse("package:${context.packageName}")
                                                            }
                                                        )
                                                    }
                                                }) {
                                                    Text("Open App Info")
                                                }
                                            }
                                        }
                                    }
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
                                BridgerSlider(
                                    value = relayState.volume,
                                    onValueChange = { service?.audioRelayModule?.setVolume(it) },
                                    valueRange = 0f..1.5f
                                )
                                Text("Latency Buffer: ${relayState.bufferMs} ms", style = MaterialTheme.typography.bodySmall)
                                BridgerSlider(
                                    value = relayState.bufferMs.toFloat(),
                                    onValueChange = { service?.audioRelayModule?.setBufferMs(it.toInt()) },
                                    valueRange = 40f..300f
                                )
                            }
                        }
                    }

                    if (BuildConfig.IS_FULL_EDITION && termuxEnabled) {
                        item(key = "termux_card") {
                            val tok = remember(service) { EditionCapabilities.termuxLocalToken() }
                            var showCurl by remember { mutableStateOf(false) }
                            Card(
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(22.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                            ) {
                                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Termux Power-User Hook", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "Local endpoint ready on 127.0.0.1:53319 for scripts and build alerts.",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    if (tok.isNotBlank()) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedButton(onClick = { showCurl = !showCurl }) {
                                                Text(if (showCurl) "Hide Command" else "Show curl Command")
                                            }
                                            OutlinedButton(onClick = {
                                                val curl = "curl -H \"Authorization: Bearer $tok\" -X POST http://127.0.0.1:53319/notify -d '{\"title\":\"Termux\",\"text\":\"Build done!\"}'"
                                                clipMgr.setText(AnnotatedString(curl))
                                                onBanner("Copied Termux curl command!")
                                            }) { Text("Copy") }
                                        }
                                        if (showCurl) {
                                            val curl = "curl -H \"Authorization: Bearer $tok\" -X POST http://127.0.0.1:53319/notify -d '{\"title\":\"Termux\",\"text\":\"Build done!\"}'"
                                            Surface(
                                                shape = RoundedCornerShape(12.dp),
                                                color = MaterialTheme.colorScheme.surfaceContainerHigh
                                            ) {
                                                Text(
                                                    curl,
                                                    fontFamily = FontFamily.Monospace,
                                                    style = MaterialTheme.typography.bodySmall,
                                                    modifier = Modifier.padding(10.dp)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Cohesive Material 3 Permissions Health Card
                    item(key = "perms_health_card") {
                        val permItems = buildList {
                            add(
                                PermissionRowItem(
                                    id = "battery",
                                    title = "Always-On & Boot Auto-Start",
                                    subtitle = "Keeps sync alive after reboot and stops One UI from sleeping BridgerDroid. Without this, sync only runs while the app is open.",
                                    granted = batteryUnrestricted,
                                    actionLabel = "Allow",
                                    onFix = {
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
                            )
                            add(
                                PermissionRowItem(
                                    id = "dnd_policy",
                                    title = "Do Not Disturb / Ringer Access",
                                    subtitle = "Lets Desktop switch Silent / Vibrate / Normal and sync DND. Without this, clipboard, files, and mirroring still work.",
                                    granted = dndPolicyOk,
                                    actionLabel = "Allow",
                                    onFix = {
                                        runCatching {
                                            context.startActivity(
                                                Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
                                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                            )
                                        }
                                    }
                                )
                            )
                            if (BuildConfig.IS_FULL_EDITION) {
                                add(
                                    PermissionRowItem(
                                        id = "listener",
                                        title = "ALL Notifications & OTP Listener",
                                        subtitle = "So PC toasts can show app icons and OTPs. Without this, files, clipboard, and mirroring still work.",
                                        granted = listenerOk,
                                        actionLabel = "Enable",
                                        onFix = {
                                            EditionCapabilities.openNotificationListenerSettingsIntent()?.let {
                                                runCatching { context.startActivity(it) }
                                            }
                                        }
                                    )
                                )
                            }
                            if (BuildConfig.IS_FULL_EDITION) {
                                add(
                                    PermissionRowItem(
                                        id = "overlay",
                                        title = "Seamless Background Clipboard (Overlay)",
                                        subtitle = "So copying on Android syncs to PC automatically. Without this, you can still use the Share Sheet or Quick Settings tile.",
                                        granted = overlayOk,
                                        actionLabel = "Allow",
                                        onFix = {
                                            context.startActivity(
                                                Intent(
                                                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                                    Uri.parse("package:${context.packageName}")
                                                )
                                            )
                                        }
                                    )
                                )
                            }
                            add(
                                PermissionRowItem(
                                    id = "media",
                                    title = "Photos & Videos (Native Gallery)",
                                    subtitle = "So Desktop can browse albums and grab screenshots locally. Without this, direct file drops and mirroring still work.",
                                    granted = mediaOk,
                                    actionLabel = "Grant",
                                    onFix = {
                                        val perms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                            arrayOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO)
                                        } else {
                                            arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
                                        }
                                        mediaLauncher.launch(perms)
                                    }
                                )
                            )
                            if (BuildConfig.IS_FULL_EDITION) {
                                add(
                                    PermissionRowItem(
                                        id = "sms",
                                        title = "Calls & SMS Hub",
                                        subtitle = "So Desktop can pause PC music on calls and reply to SMS locally. Without this, notifications and files still work.",
                                        granted = smsOk,
                                        actionLabel = "Grant",
                                        onFix = {
                                            val perms = EditionCapabilities.smsPermissionNames()
                                            if (perms.isNotEmpty()) commsLauncher.launch(perms)
                                        }
                                    )
                                )
                            }
                            add(
                                PermissionRowItem(
                                    id = "mic",
                                    title = "Microphone (Mic-Only Mode)",
                                    subtitle = "So your phone can act as a denoised PC mic. Without this, camera, clipboard, and file sharing still work.",
                                    granted = micOk,
                                    actionLabel = "Grant",
                                    onFix = { micLauncher.launch(Manifest.permission.RECORD_AUDIO) }
                                )
                            )
                            add(
                                PermissionRowItem(
                                    id = "notif",
                                    title = "Foreground Notification Permission",
                                    subtitle = "Shows connect/disconnect status and Android 13+ alerts. Without this, sync still works but status alerts stay hidden.",
                                    granted = notifOk,
                                    actionLabel = "Grant",
                                    onFix = onRequestNotifications
                                )
                            )
                            add(
                                PermissionRowItem(
                                    id = "camera",
                                    title = "Camera (QR & Webcam)",
                                    subtitle = "Scans the Desktop pairing QR and powers webcam mode. Without this, you can still pair via 6-digit PIN or USB.",
                                    granted = cameraOk,
                                    actionLabel = "Grant",
                                    onFix = onRequestCamera
                                )
                            )
                        }
                        val isUsb = sessionState.transport.contains("USB", ignoreCase = true)
                        PermissionsHealthCard(
                            permissions = permItems,
                            usbConnected = isUsb,
                            onRunUsbBoost = if (BuildConfig.IS_FULL_EDITION) {
                                {
                                    onBanner("Connect USB & click 'Boost Phone Now' in Desktop → Health & Logs to grant auto-clipboard.")
                                }
                            } else null
                        )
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
    val clipMgr = LocalClipboardManager.current
    var filterLevel by remember { mutableStateOf("ALL") }
    var query by remember { mutableStateOf("") }
    val filtered = remember(logs, filterLevel, query) {
        logs.asReversed().filter { row ->
            (filterLevel == "ALL" || row.level.equals(filterLevel, ignoreCase = true)) &&
                (query.isBlank() || row.message.contains(query, true) || row.component.contains(query, true))
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "logs_header") {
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
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Live Diagnostics", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            Text(
                                "${filtered.size} of ${logs.size} events captured locally",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Row {
                            TextButton(onClick = {
                                val text = filtered.take(100).joinToString("\n") { "${it.timestamp} [${it.level}] ${it.component}: ${it.message}" }
                                clipMgr.setText(AnnotatedString(text))
                            }) { Text("Copy") }
                            TextButton(onClick = { DiagnosticsLog.clear() }) { Text("Clear") }
                        }
                    }
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        label = { Text("Search logs") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("ALL", "INFO", "WARN").forEach { lvl ->
                            FilterChip(
                                selected = filterLevel == lvl,
                                onClick = { filterLevel = lvl },
                                label = { Text(lvl.lowercase().replaceFirstChar { it.uppercase() }) }
                            )
                        }
                    }
                }
            }
        }
        if (filtered.isEmpty()) {
            item(key = "logs_empty") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Text(
                        "No matching diagnostic events yet.",
                        modifier = Modifier.padding(16.dp),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        } else {
            items(filtered, key = { it.id }, contentType = { "log_row" }) { item ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                item.component,
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.SemiBold,
                                color = if (item.level.equals("WARN", true)) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                            )
                            Text(item.timestamp, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(item.message, style = MaterialTheme.typography.bodyMedium)
                    }
                }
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
    var apkDownloading by remember { mutableStateOf(false) }
    var apkProgress by remember { mutableStateOf(0f) }
    var apkStatus by remember { mutableStateOf("") }
    var downloadedApk by remember { mutableStateOf<java.io.File?>(null) }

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
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.12f)
                    ) {
                        Text(
                            "Made in India",
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onPrimaryContainer,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                        )
                    }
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
                    if (!BuildConfig.IS_FULL_EDITION) {
                        var upBusy by remember { mutableStateOf(false) }
                        var upMsg by remember { mutableStateOf("") }
                        OutlinedButton(
                            enabled = !upBusy,
                            onClick = {
                                upBusy = true
                                upMsg = "Downloading Full APK..."
                                scope.launch {
                                    val fi = UpdateChecker.fullEditionInfo()
                                    val res = UpdateChecker.downloadAndVerifyApk(context, fi) { _, m -> upMsg = m }
                                    upBusy = false
                                    res.fold(
                                        onSuccess = { f ->
                                            upMsg = runCatching { UpdateChecker.launchApkInstaller(context, f) }
                                                .getOrElse { "Downloaded — open Downloads to install" }
                                        },
                                        onFailure = { e -> upMsg = "Failed: ${e.message}" }
                                    )
                                }
                            }
                        ) {
                            Text(if (upBusy) "Downloading Full APK..." else "Upgrade to Full Edition (Notifications / SMS / Auto-Clipboard)", maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        if (upMsg.isNotBlank()) {
                            Text(upMsg, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onPrimaryContainer)
                        }
                    }
                }
            }
        }
        item(key = "appearance") {
            val themeState by ThemePrefs.state.collectAsState()
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(22.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Appearance & Theme", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    Text(
                        "Match your Windows PC look — choose light, dark, pure AMOLED black, and accent color.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    val modes = listOf(
                        "system" to "Auto",
                        "light" to "Light",
                        "dark" to "Dark",
                        "amoled" to "AMOLED"
                    )
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                        modes.forEachIndexed { idx, (key, label) ->
                            SegmentedButton(
                                selected = themeState.themeMode == key,
                                onClick = { ThemePrefs.setThemeMode(context, key) },
                                shape = SegmentedButtonDefaults.itemShape(index = idx, count = modes.size),
                                icon = {},
                                label = { Text(label, maxLines = 1, softWrap = false, style = MaterialTheme.typography.labelSmall) }
                            )
                        }
                    }
                    Text("Accent Color", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val sysDark = androidx.compose.foundation.isSystemInDarkTheme()
                    val dynamicSupported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    val dynamicSwatch = if (dynamicSupported) {
                        val dark = themeState.themeMode == "dark" || themeState.themeMode == "amoled" || (themeState.themeMode == "system" && sysDark)
                        if (dark) androidx.compose.material3.dynamicDarkColorScheme(context).primary
                        else androidx.compose.material3.dynamicLightColorScheme(context).primary
                    } else {
                        androidx.compose.ui.graphics.Color(0xFF4F5DE8)
                    }
                    androidx.compose.foundation.lazy.LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val accents = buildList {
                            if (dynamicSupported) add(Triple("dynamic", "Wallpaper", dynamicSwatch))
                            add(Triple("indigo", "Indigo", androidx.compose.ui.graphics.Color(0xFF4F5DE8)))
                            add(Triple("emerald", "Emerald", androidx.compose.ui.graphics.Color(0xFF059669)))
                            add(Triple("rose", "Rose", androidx.compose.ui.graphics.Color(0xFFE11D48)))
                            add(Triple("amber", "Amber", androidx.compose.ui.graphics.Color(0xFFD97706)))
                            add(Triple("ocean", "Ocean", androidx.compose.ui.graphics.Color(0xFF0284C7)))
                        }
                        items(accents.size) { idx ->
                            val (presetKey, label, swatch) = accents[idx]
                            val selected = themeState.accentPreset == presetKey
                            androidx.compose.material3.FilterChip(
                                selected = selected,
                                onClick = { ThemePrefs.setAccentPreset(context, presetKey) },
                                leadingIcon = {
                                    androidx.compose.foundation.layout.Box(
                                        modifier = Modifier
                                            .size(12.dp)
                                            .background(swatch, androidx.compose.foundation.shape.CircleShape)
                                    )
                                },
                                label = { Text(label, maxLines = 1, style = MaterialTheme.typography.labelSmall) }
                            )
                        }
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
                    if (apkDownloading || apkStatus.isNotBlank()) {
                        if (apkDownloading) {
                            if (apkProgress > 0f) {
                                androidx.compose.material3.LinearProgressIndicator(
                                    progress = { apkProgress },
                                    modifier = Modifier.fillMaxWidth()
                                )
                            } else {
                                androidx.compose.material3.LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                            }
                        }
                        Text(
                            apkStatus,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val avail = updateInfo?.takeIf { it.updateAvailable }
                        if (avail != null) {
                            Button(
                                enabled = !apkDownloading,
                                onClick = {
                                    val ready = downloadedApk
                                    if (ready != null && ready.exists()) {
                                        apkStatus = runCatching { UpdateChecker.launchApkInstaller(context, ready) }
                                            .getOrElse { "Installer error: ${it.message}" }
                                        return@Button
                                    }
                                    apkDownloading = true
                                    apkProgress = 0f
                                    apkStatus = "Starting download..."
                                    scope.launch {
                                        val res = UpdateChecker.downloadAndVerifyApk(context, avail) { pct, msg ->
                                            apkProgress = pct
                                            apkStatus = msg
                                        }
                                        apkDownloading = false
                                        res.fold(
                                            onSuccess = { f ->
                                                downloadedApk = f
                                                apkProgress = 1f
                                                apkStatus = runCatching { UpdateChecker.launchApkInstaller(context, f) }
                                                    .getOrElse { "Tap Install Update (${it.message})" }
                                            },
                                            onFailure = { e -> apkStatus = "Failed: ${e.message}" }
                                        )
                                    }
                                }
                            ) {
                                Text(
                                    when {
                                        apkDownloading -> "Downloading..."
                                        downloadedApk != null -> "Install Update"
                                        else -> "Download v${avail.latestVersion}"
                                    },
                                    maxLines = 1
                                )
                            }
                        } else {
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
                        }
                        OutlinedButton(onClick = {
                            val url = updateInfo?.releaseUrl ?: "https://github.com/SenseGamein1/BridgerDroid/releases/latest"
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                        }) { Text("Open Releases") }
                    }
                }
            }
        }
        item(key = "id") {
            var showSecDetails by remember { mutableStateOf(false) }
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
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                IdentityManager.friendlyDeviceName(service?.identity?.deviceName),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                "End-to-end encrypted · TLS 1.3",
                                style = MaterialTheme.typography.bodyMedium,
                                color = Color(0xFF6EE7B7)
                            )
                        }
                        TextButton(onClick = { showSecDetails = !showSecDetails }) {
                            Text(if (showSecDetails) "Hide" else "Details")
                        }
                    }
                    if (showSecDetails) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceContainerHigh
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    "Certificate Fingerprint: ${service?.identity?.spkiSha256?.take(24).orEmpty()}…",
                                    fontFamily = FontFamily.Monospace,
                                    style = MaterialTheme.typography.bodySmall
                                )
                                Text(
                                    "LAN pairing requires a valid 6-digit PIN or QR code with pinned ECDSA P-256 certificates.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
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
