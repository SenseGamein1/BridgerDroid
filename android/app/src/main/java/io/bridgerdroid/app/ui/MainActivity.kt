package io.bridgerdroid.app.ui

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.graphics.Color as AndroidColor
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.HealthAndSafety
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.TouchApp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import io.bridgerdroid.app.core.DiscoveredHost
import io.bridgerdroid.app.core.SessionState
import io.bridgerdroid.app.core.UpdateChecker
import io.bridgerdroid.app.service.BridgeForegroundService
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private var serviceState by mutableStateOf<BridgeForegroundService?>(null)

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            serviceState = (binder as? BridgeForegroundService.LocalBinder)?.service()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            serviceState = null
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installCrashRecorder(applicationContext)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)
        BridgeForegroundService.start(this)
        bindService(
            Intent(this, BridgeForegroundService::class.java),
            connection,
            Context.BIND_AUTO_CREATE
        )

        setContent {
            val initialTab = intent?.getStringExtra("open_tab")
            BridgerDroidTheme {
                BridgerDroidApp(service = serviceState, initialIntentTab = initialTab)
            }
        }
    }

    private fun installCrashRecorder(appCtx: Context) {
        if (crashRecorderInstalled) return
        crashRecorderInstalled = true
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            runCatching {
                val sw = StringWriter()
                throwable.printStackTrace(PrintWriter(sw))
                val text = "BridgerDroid crash (${Build.MANUFACTURER} ${Build.MODEL}, API ${Build.VERSION.SDK_INT}, thread=${thread.name})\n$sw"
                File(appCtx.filesDir, "last_crash.txt").writeText(text.take(6000))
            }
            prev?.uncaughtException(thread, throwable)
        }
    }

    companion object {
        @Volatile
        private var crashRecorderInstalled = false
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            // Seamlessly sync any newly copied phone clipboard item -> PC whenever app regains focus
            serviceState?.clipboardModule?.pushCurrentClipboard(lifecycleScope, silentIfEmpty = true)
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        // Hardware Volume Rocker -> PC Master Volume while Desk Stand is active!
        if (DeskStandState.active && (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            val svc = serviceState ?: return super.onKeyDown(keyCode, event)
            val cur = svc.dockModule.mixer.value.masterVolume
            val delta = if (keyCode == KeyEvent.KEYCODE_VOLUME_UP) 0.05f else -0.05f
            svc.dockModule.setVolume(lifecycleScope, "__master__", (cur + delta).coerceIn(0f, 1f), null)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        runCatching { unbindService(connection) }
        super.onDestroy()
    }
}

private enum class NavTab(val label: String) {
    CONNECT("Connect"),
    DOCK("PC Dock"),
    TRACKPAD("Trackpad"),
    FEATURES("Features"),
    MORE("More")
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BridgerDroidApp(service: BridgeForegroundService?, initialIntentTab: String? = null) {
    val context = LocalContext.current
    val clipboardManager = LocalClipboardManager.current
    val isExpanded = LocalConfiguration.current.screenWidthDp >= 720
    val scope = rememberCoroutineScope()
    var lastCrashReport by remember {
        mutableStateOf(
            runCatching {
                val f = File(context.filesDir, "last_crash.txt")
                if (f.exists()) f.readText().takeIf { it.isNotBlank() } else null
            }.getOrNull()
        )
    }
    var tab by remember {
        mutableStateOf(
            when (initialIntentTab) {
                "desk_stand" -> NavTab.DOCK
                "trackpad" -> NavTab.TRACKPAD
                else -> NavTab.CONNECT
            }
        )
    }
    var moreSubTab by remember { mutableIntStateOf(0) }
    val navHistory = remember { mutableStateListOf<Pair<NavTab, Int>>() }
    var deskStandActive by remember { mutableStateOf(initialIntentTab == "desk_stand") }
    var permRefreshSignal by remember { mutableIntStateOf(0) }
    var showQrScanner by remember { mutableStateOf(false) }
    var bannerMessage by remember { mutableStateOf<String?>(null) }

    fun navigateTo(nextTab: NavTab, nextMoreSub: Int = moreSubTab) {
        if (nextTab == tab && (nextTab != NavTab.MORE || nextMoreSub == moreSubTab)) return
        navHistory.add(tab to moreSubTab)
        if (navHistory.size > 20) navHistory.removeAt(0)
        if (nextTab != NavTab.DOCK) deskStandActive = false
        tab = nextTab
        moreSubTab = nextMoreSub
    }

    // Back button pops previous menu/sub-tab instead of instantly exiting the app!
    BackHandler(enabled = showQrScanner || deskStandActive || navHistory.isNotEmpty() || tab != NavTab.CONNECT) {
        when {
            showQrScanner -> showQrScanner = false
            deskStandActive -> deskStandActive = false
            navHistory.isNotEmpty() -> {
                val (prevTab, prevSub) = navHistory.removeAt(navHistory.lastIndex)
                tab = prevTab
                moreSubTab = prevSub
            }
            else -> tab = NavTab.CONNECT
        }
    }

    val cameraLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        permRefreshSignal++
        if (granted) {
            onBannerHint(tab) { showQrScanner = true }
            bannerMessage = "Camera permission granted!"
        } else {
            bannerMessage = "Camera permission is required to scan the QR code."
        }
    }

    val notifLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        permRefreshSignal++
    }

    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        val info = UpdateChecker.checkLatest(context)
        if (info.updateAvailable) {
            bannerMessage = "BridgerDroid v${info.latestVersion} available! Open More → About to update."
        }
    }

    val sessionState by (service?.session?.state?.collectAsState() ?: remember {
        mutableStateOf(SessionState())
    })

    if (showQrScanner && service != null) {
        QrScannerDialog(
            onQrScanned = { uri ->
                showQrScanner = false
                service.session.pairWithQr(scope, uri) { result ->
                    scope.launch {
                        bannerMessage = result.fold(
                            onSuccess = { it },
                            onFailure = { "Pairing failed: ${it.message}" }
                        )
                    }
                }
            },
            onDismiss = { showQrScanner = false }
        )
    }

    Scaffold(
        containerColor = if (deskStandActive) androidx.compose.ui.graphics.Color.Black else MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets.safeDrawing,
        topBar = {
            if (!deskStandActive) {
                TopAppBar(
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.background
                    ),
                    title = { Text("BridgerDroid", fontWeight = FontWeight.SemiBold) },
                    actions = {
                        StatusChip(
                            connected = sessionState.connected,
                            label = if (sessionState.connected) {
                                val rtt = sessionState.rttMs?.let { " · ${it}ms" }.orEmpty()
                                "${sessionState.transport}$rtt"
                            } else "Ready",
                            onClick = { service?.session?.sendPingNow(scope) }
                        )
                        Spacer(Modifier.width(12.dp))
                    }
                )
            }
        },
        bottomBar = {
            if (!deskStandActive && !isExpanded) {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                    NavigationBarItem(
                        selected = tab == NavTab.CONNECT,
                        onClick = { navigateTo(NavTab.CONNECT) },
                        icon = { Icon(Icons.Default.Link, contentDescription = null) },
                        label = { Text(NavTab.CONNECT.label) }
                    )
                    NavigationBarItem(
                        selected = tab == NavTab.DOCK,
                        onClick = { navigateTo(NavTab.DOCK) },
                        icon = { Icon(Icons.Default.Dashboard, contentDescription = null) },
                        label = { Text(NavTab.DOCK.label) }
                    )
                    NavigationBarItem(
                        selected = tab == NavTab.TRACKPAD,
                        onClick = { navigateTo(NavTab.TRACKPAD) },
                        icon = { Icon(Icons.Default.TouchApp, contentDescription = null) },
                        label = { Text(NavTab.TRACKPAD.label) }
                    )
                    NavigationBarItem(
                        selected = tab == NavTab.FEATURES,
                        onClick = { navigateTo(NavTab.FEATURES) },
                        icon = { Icon(Icons.Default.Apps, contentDescription = null) },
                        label = { Text(NavTab.FEATURES.label) }
                    )
                    NavigationBarItem(
                        selected = tab == NavTab.MORE,
                        onClick = { navigateTo(NavTab.MORE, 0) },
                        icon = { Icon(Icons.Default.HealthAndSafety, contentDescription = null) },
                        label = { Text(NavTab.MORE.label) }
                    )
                }
            }
        }
    ) { padding ->
        Row(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (!deskStandActive && isExpanded) {
                NavigationRail(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                    Spacer(Modifier.height(12.dp))
                    NavigationRailItem(
                        selected = tab == NavTab.CONNECT,
                        onClick = { navigateTo(NavTab.CONNECT) },
                        icon = { Icon(Icons.Default.Link, contentDescription = null) },
                        label = { Text(NavTab.CONNECT.label) }
                    )
                    NavigationRailItem(
                        selected = tab == NavTab.DOCK,
                        onClick = { navigateTo(NavTab.DOCK) },
                        icon = { Icon(Icons.Default.Dashboard, contentDescription = null) },
                        label = { Text(NavTab.DOCK.label) }
                    )
                    NavigationRailItem(
                        selected = tab == NavTab.TRACKPAD,
                        onClick = { navigateTo(NavTab.TRACKPAD) },
                        icon = { Icon(Icons.Default.TouchApp, contentDescription = null) },
                        label = { Text(NavTab.TRACKPAD.label) }
                    )
                    NavigationRailItem(
                        selected = tab == NavTab.FEATURES,
                        onClick = { navigateTo(NavTab.FEATURES) },
                        icon = { Icon(Icons.Default.Apps, contentDescription = null) },
                        label = { Text(NavTab.FEATURES.label) }
                    )
                    NavigationRailItem(
                        selected = tab == NavTab.MORE,
                        onClick = { navigateTo(NavTab.MORE, 0) },
                        icon = { Icon(Icons.Default.HealthAndSafety, contentDescription = null) },
                        label = { Text(NavTab.MORE.label) }
                    )
                }
            }
            Column(modifier = Modifier.weight(1f).fillMaxSize()) {
                AnimatedVisibility(visible = lastCrashReport != null && !deskStandActive) {
                    lastCrashReport?.let { crashTxt ->
                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 6.dp),
                            shape = RoundedCornerShape(18.dp),
                            colors = CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.errorContainer
                            )
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    "Previous crash log saved locally",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = MaterialTheme.colorScheme.onErrorContainer,
                                    fontWeight = FontWeight.SemiBold
                                )
                                Text(
                                    crashTxt.lineSequence().take(2).joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onErrorContainer
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = {
                                        scope.launch {
                                            val res = UpdateChecker.submitFeedback(
                                                context = context,
                                                category = "crash",
                                                message = "Auto-sent crash log from Android app banner",
                                                crashLog = crashTxt
                                            )
                                            res.fold(
                                                onSuccess = { id ->
                                                    runCatching { File(context.filesDir, "last_crash.txt").delete() }
                                                    lastCrashReport = null
                                                    bannerMessage = "Crash report #$id sent to BridgerBase!"
                                                },
                                                onFailure = { e -> bannerMessage = "Send failed: ${e.message}" }
                                            )
                                        }
                                    }) { Text("Send Report", maxLines = 1) }
                                    OutlinedButton(onClick = {
                                        clipboardManager.setText(AnnotatedString(crashTxt))
                                        bannerMessage = "Crash report copied to clipboard"
                                    }) { Text("Copy", maxLines = 1) }
                                    TextButton(onClick = {
                                        runCatching { File(context.filesDir, "last_crash.txt").delete() }
                                        lastCrashReport = null
                                    }) { Text("Dismiss") }
                                }
                            }
                        }
                    }
                }
                AnimatedVisibility(visible = bannerMessage != null) {
                bannerMessage?.let { msg ->
                    val isErr = listOf("failed", "error", "denied", "mismatch", "timeout").any { msg.contains(it, ignoreCase = true) }
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp),
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(
                            containerColor = if (isErr) MaterialTheme.colorScheme.errorContainer
                            else MaterialTheme.colorScheme.primaryContainer
                        )
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                msg,
                                modifier = Modifier.weight(1f),
                                style = MaterialTheme.typography.bodySmall,
                                color = if (isErr) MaterialTheme.colorScheme.onErrorContainer
                                else MaterialTheme.colorScheme.onPrimaryContainer
                            )
                            TextButton(onClick = { bannerMessage = null }) {
                                Text(
                                    "OK",
                                    color = if (isErr) MaterialTheme.colorScheme.onErrorContainer
                                    else MaterialTheme.colorScheme.onPrimaryContainer
                                )
                            }
                        }
                    }
                }
            }

            AnimatedContent(
                targetState = tab,
                transitionSpec = { fadeIn(tween(150)) togetherWith fadeOut(tween(90)) },
                label = "tab_switch"
            ) { currentTab ->
                when (currentTab) {
                    NavTab.CONNECT -> ConnectScreen(
                        service = service,
                        sessionState = sessionState,
                        onOpenDock = { navigateTo(NavTab.DOCK) },
                        onOpenTrackpad = { navigateTo(NavTab.TRACKPAD) },
                        onOpenFeatures = { navigateTo(NavTab.FEATURES) },
                        onScanQr = {
                            if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA)
                                == PackageManager.PERMISSION_GRANTED
                            ) showQrScanner = true
                            else cameraLauncher.launch(Manifest.permission.CAMERA)
                        },
                        onBanner = { bannerMessage = it }
                    )

                    NavTab.DOCK -> DockScreen(
                        service = service,
                        connected = sessionState.connected,
                        deskStandActive = deskStandActive,
                        onDeskStandChanged = { deskStandActive = it },
                        onBanner = { bannerMessage = it }
                    )

                    NavTab.TRACKPAD -> TrackpadScreen(
                        service = service,
                        onBanner = { bannerMessage = it }
                    )

                    NavTab.FEATURES -> FeaturesScreen(
                        service = service,
                        onOpenDock = { navigateTo(NavTab.DOCK) },
                        onOpenTrackpad = { navigateTo(NavTab.TRACKPAD) },
                        onOpenClipboard = { navigateTo(NavTab.MORE, 1) },
                        onOpenHealth = { navigateTo(NavTab.MORE, 0) }
                    )

                    NavTab.MORE -> PermissionHealthScreen(
                        service = service,
                        subTab = moreSubTab,
                        permRefreshSignal = permRefreshSignal,
                        onSubTabChange = { nextSub -> navigateTo(NavTab.MORE, nextSub) },
                        onRequestCamera = { cameraLauncher.launch(Manifest.permission.CAMERA) },
                        onRequestNotifications = {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            }
                        },
                        onBanner = { bannerMessage = it }
                    )
                }
            }
        }
        }
    }
}

private fun onBannerHint(tab: NavTab, openScanner: () -> Unit) {
    if (tab == NavTab.CONNECT) openScanner()
}

@Composable
private fun StatusChip(connected: Boolean, label: String, onClick: () -> Unit) {
    // Sleek dark-emerald USB pill matching Desktop Material 3 studio (zero harsh bright mint!)
    val isUsb = connected && label.contains("USB", ignoreCase = true) && !label.contains("Wi-Fi", ignoreCase = true)
    val dotColor = when {
        isUsb -> Color(0xFF34D399)
        connected -> MaterialTheme.colorScheme.primary
        else -> MaterialTheme.colorScheme.onSurfaceVariant
    }
    AssistChip(
        onClick = onClick,
        shape = RoundedCornerShape(999.dp),
        colors = AssistChipDefaults.assistChipColors(
            containerColor = when {
                isUsb -> Color(0xFF0E2A20)
                connected -> MaterialTheme.colorScheme.primaryContainer
                else -> MaterialTheme.colorScheme.surfaceContainerHigh
            }
        ),
        border = if (isUsb) androidx.compose.foundation.BorderStroke(1.dp, Color(0xFF1E5C45)) else null,
        leadingIcon = {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(dotColor)
            )
        },
        label = {
            Text(
                text = label,
                style = MaterialTheme.typography.labelLarge.merge(
                    TextStyle(fontFeatureSettings = "tnum")
                ),
                color = if (isUsb) Color(0xFF6EE7B7) else MaterialTheme.colorScheme.onSurface
            )
        }
    )
}

@Composable
private fun ConnectScreen(
    service: BridgeForegroundService?,
    sessionState: SessionState,
    onOpenDock: () -> Unit,
    onOpenTrackpad: () -> Unit,
    onOpenFeatures: () -> Unit,
    onScanQr: () -> Unit,
    onBanner: (String) -> Unit
) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val discoveredHosts by (service?.discovery?.hosts?.collectAsState() ?: remember {
        mutableStateOf(emptyList())
    })
    val cpuRam by (service?.commsModule?.pcCpuRam?.collectAsState() ?: remember {
        mutableStateOf(0f to 0f)
    })
    val pcMedia by (service?.commsModule?.pcMedia?.collectAsState() ?: remember {
        mutableStateOf(io.bridgerdroid.app.modules.PcMediaInfo())
    })
    val mixer by (service?.dockModule?.mixer?.collectAsState() ?: remember {
        mutableStateOf(io.bridgerdroid.app.modules.MixerStateUi())
    })
    val clipEngine by (service?.clipboardModule?.engineLabel?.collectAsState() ?: remember {
        mutableStateOf("Ready")
    })
    val trustedPeers = remember(sessionState.connected, sessionState.peerDeviceId) {
        service?.identity?.listTrustedPeers().orEmpty()
    }
    val notifsMuted = remember(sessionState.connected) {
        !androidx.core.app.NotificationManagerCompat.from(context).areNotificationsEnabled()
    }
    val activeModuleCount = remember(service) {
        service?.moduleManager?.states?.value?.values?.count { it } ?: 0
    }
    val totalModuleCount = remember(service) {
        service?.moduleManager?.states?.value?.size ?: 0
    }
    var manualIp by remember { mutableStateOf("127.0.0.1") }
    var manualPort by remember { mutableStateOf("53317") }
    var manualPin by remember { mutableStateOf("") }
    var pinDialogHost by remember { mutableStateOf<DiscoveredHost?>(null) }
    var dialogPin by remember { mutableStateOf("") }
    var showPairOthers by remember { mutableStateOf(false) }
    val appPrefs = remember(context) { context.getSharedPreferences("bridgerdroid_prefs", android.content.Context.MODE_PRIVATE) }
    val transfers by (service?.transferModule?.transfers?.collectAsState() ?: remember { mutableStateOf(emptyList()) })
    val filePickerLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        scope.launch(kotlinx.coroutines.Dispatchers.IO) {
            var ok = 0
            for (u in uris) {
                if (service?.sendSharedUri(u) == true) ok++
            }
            kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) {
                onBanner(
                    if (ok > 0) "Sending $ok file(s) to PC → Downloads\\BridgerDroid"
                    else "Could not send selected file(s) — check connection"
                )
            }
        }
    }
    val showMilestoneNudge = remember {
        val now = System.currentTimeMillis()
        val first = appPrefs.getLong("first_launch_ms", 0L)
        if (first == 0L) {
            appPrefs.edit().putLong("first_launch_ms", now).apply()
            false
        } else {
            val dismissed = appPrefs.getBoolean("milestone_7d_dismissed", false)
            !dismissed && (now - first) >= 7L * 86_400_000L
        }
    }
    var nudgeVisible by remember { mutableStateOf(showMilestoneNudge) }

    pinDialogHost?.let { host ->
        AlertDialog(
            onDismissRequest = { pinDialogHost = null },
            title = { Text("Pair with ${host.deviceName}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Enter the 6-digit PIN shown on your PC (${host.ip}:${host.port}).")
                    OutlinedTextField(
                        value = dialogPin,
                        onValueChange = { dialogPin = it },
                        label = { Text("6-digit PIN") },
                        singleLine = true
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    val target = host
                    val pin = dialogPin.trim()
                    pinDialogHost = null
                    service?.session?.pairWithPin(
                        scope, target.ip, target.port, pin, target.spkiSha256
                    ) { res ->
                        scope.launch {
                            onBanner(res.fold({ it }, { "Connect failed: ${it.message}" }))
                        }
                    }
                }) { Text("Pair & Connect") }
            },
            dismissButton = {
                TextButton(onClick = { pinDialogHost = null }) { Text("Cancel") }
            }
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "hero") {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(
                    containerColor = if (sessionState.connected) {
                        MaterialTheme.colorScheme.primaryContainer
                    } else {
                        MaterialTheme.colorScheme.surfaceContainerLow
                    }
                )
            ) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            if (sessionState.connected) "Connected to ${sessionState.peerName}" else "Quick Pair",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f)
                        )
                        if (sessionState.connected) {
                            TextButton(onClick = { service?.session?.disconnect() }) {
                                Text("Disconnect", color = MaterialTheme.colorScheme.onPrimaryContainer)
                            }
                        }
                    }
                    if (sessionState.connected) {
                        Text(
                            "${sessionState.transport} · ${sessionState.rttMs?.let { "${it} ms" } ?: "measuring…"} · Live sync active",
                            style = MaterialTheme.typography.bodySmall.merge(TextStyle(fontFeatureSettings = "tnum")),
                            color = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Button(
                                modifier = Modifier.weight(1f),
                                onClick = { filePickerLauncher.launch(arrayOf("*/*")) }
                            ) { Text("Send Files", maxLines = 1) }
                            OutlinedButton(
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    service?.clipboardModule?.pushCurrentClipboard(scope)
                                    onBanner("Synced clipboard to PC")
                                }
                            ) { Text("Push Clip", maxLines = 1) }
                            OutlinedButton(
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    service?.dockModule?.sendPower(scope, io.bridgerdroid.app.proto.PowerAction.POWER_LOCK)
                                    onBanner("Locked PC")
                                }
                            ) { Text("Lock PC", maxLines = 1) }
                        }
                    } else {
                        Text(
                            "Runs automatically on boot. Scan the QR code on BridgerDroid Desktop or pair over USB ADB.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Button(onClick = onScanQr) {
                            Icon(Icons.Default.QrCodeScanner, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text("Scan Desktop QR Code", maxLines = 1)
                        }
                    }
                }
            }
        }

        if (transfers.isNotEmpty()) {
            item(key = "live_transfers") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Recent File Transfers", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        transfers.take(3).forEach { tr ->
                            val pct = if (tr.totalBytes > 0L) (tr.transferredBytes.toFloat() / tr.totalBytes.toFloat()).coerceIn(0f, 1f) else if (tr.state == "completed") 1f else 0f
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        tr.filename,
                                        style = MaterialTheme.typography.bodyMedium,
                                        fontWeight = FontWeight.Medium,
                                        maxLines = 1,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Text(
                                        if (tr.state == "sending" || tr.state == "receiving") "${(pct * 100).toInt()}%" else tr.state.replaceFirstChar { it.uppercase() },
                                        style = MaterialTheme.typography.labelMedium.merge(TextStyle(fontFeatureSettings = "tnum")),
                                        color = if (tr.state == "failed") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                                    )
                                }
                                if (tr.state == "sending" || tr.state == "receiving") {
                                    androidx.compose.material3.LinearProgressIndicator(
                                        progress = { pct },
                                        modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(99.dp))
                                    )
                                }
                                if (tr.detail.isNotBlank()) {
                                    Text(tr.detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            }
        }

        if (nudgeVisible) {
            item(key = "milestone_nudge") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            "Enjoying BridgerDroid for a week?",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                        Text(
                            "Drop a feature idea or quick rating on BridgerBase — one tap, zero accounts.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = {
                                appPrefs.edit().putBoolean("milestone_7d_dismissed", true).apply()
                                nudgeVisible = false
                                runCatching {
                                    context.startActivity(
                                        android.content.Intent(
                                            android.content.Intent.ACTION_VIEW,
                                            android.net.Uri.parse(UpdateChecker.COMMUNITY_HUB_URL + "/feedback")
                                        )
                                    )
                                }
                            }) { Text("Share Feedback", maxLines = 1) }
                            TextButton(onClick = {
                                appPrefs.edit().putBoolean("milestone_7d_dismissed", true).apply()
                                nudgeVisible = false
                            }) { Text("Dismiss") }
                        }
                    }
                }
            }
        }

        if (notifsMuted) {
            item(key = "notif_warn") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                                "Phone Alerts Disabled",
                                style = MaterialTheme.typography.titleSmall,
                                color = MaterialTheme.colorScheme.onErrorContainer,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                "Enable BridgerDroid notifications so you receive Connected & Disconnected alerts.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onErrorContainer
                            )
                        }
                        Button(onClick = {
                            val i = android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName)
                            runCatching { context.startActivity(i) }
                        }) { Text("Enable", maxLines = 1) }
                    }
                }
            }
        }

        if (sessionState.connected) {
            item(key = "pc_vitals") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("PC Live Vitals", style = MaterialTheme.typography.titleMedium)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    "CPU ${cpuRam.first.toInt()}%",
                                    style = MaterialTheme.typography.labelLarge.merge(TextStyle(fontFeatureSettings = "tnum"))
                                )
                                Spacer(Modifier.height(4.dp))
                                androidx.compose.material3.LinearProgressIndicator(
                                    progress = { (cpuRam.first / 100f).coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(99.dp))
                                )
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    "RAM ${cpuRam.second.toInt()}%",
                                    style = MaterialTheme.typography.labelLarge.merge(TextStyle(fontFeatureSettings = "tnum"))
                                )
                                Spacer(Modifier.height(4.dp))
                                androidx.compose.material3.LinearProgressIndicator(
                                    progress = { (cpuRam.second / 100f).coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(99.dp))
                                )
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    if (pcMedia.title.isNotBlank()) pcMedia.title else "No PC media playing",
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Medium,
                                    maxLines = 1
                                )
                                Text(
                                    if (pcMedia.artist.isNotBlank()) pcMedia.artist else "Master volume ${(mixer.masterVolume * 100).toInt()}%",
                                    style = MaterialTheme.typography.bodySmall.merge(TextStyle(fontFeatureSettings = "tnum")),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1
                                )
                            }
                            Row {
                                androidx.compose.material3.TextButton(onClick = {
                                    service?.commsModule?.sendMediaCommand(scope, io.bridgerdroid.app.proto.MediaAction.MEDIA_PREV)
                                }) { Text("⏮") }
                                androidx.compose.material3.TextButton(onClick = {
                                    service?.commsModule?.sendMediaCommand(scope, io.bridgerdroid.app.proto.MediaAction.MEDIA_PLAY_PAUSE)
                                }) { Text(if (pcMedia.isPlaying) "⏸" else "▶") }
                                androidx.compose.material3.TextButton(onClick = {
                                    service?.commsModule?.sendMediaCommand(scope, io.bridgerdroid.app.proto.MediaAction.MEDIA_NEXT)
                                }) { Text("⏭") }
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            val clipLabel = if (
                                clipEngine.contains("Auto", true) ||
                                clipEngine.contains("ADB", true) ||
                                clipEngine.contains("Accessibility", true) ||
                                clipEngine.contains("Overlay", true)
                            ) "Auto-Clipboard · Active" else "Clipboard · $clipEngine"
                            Text(
                                clipLabel,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.primary
                            )
                            Text(
                                if (totalModuleCount > 0) "$activeModuleCount/$totalModuleCount modules active" else "Active",
                                style = MaterialTheme.typography.labelSmall.merge(TextStyle(fontFeatureSettings = "tnum")),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }

            item(key = "home_quick_actions") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Quick Actions", style = MaterialTheme.typography.titleMedium)
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(modifier = Modifier.weight(1f), onClick = onOpenDock) {
                                Text("Desk Stand", maxLines = 1)
                            }
                            OutlinedButton(modifier = Modifier.weight(1f), onClick = onOpenTrackpad) {
                                Text("Trackpad", maxLines = 1)
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(modifier = Modifier.weight(1f), onClick = onOpenFeatures) {
                                Text("Modules", maxLines = 1)
                            }
                            OutlinedButton(
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    service?.dockModule?.sendPower(scope, io.bridgerdroid.app.proto.PowerAction.POWER_SLEEP)
                                    onBanner("Sent Sleep PC command")
                                }
                            ) {
                                Text("Sleep PC", maxLines = 1)
                            }
                        }
                    }
                }
            }

            item(key = "pair_toggle") {
                OutlinedButton(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { showPairOthers = !showPairOthers }
                ) {
                    Text(if (showPairOthers) "Hide Pairing Options" else "Pair Another PC / Manual IP")
                }
            }
        }

        if (!sessionState.connected || showPairOthers) {
            item(key = "discovered") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Discovered PCs (LAN)", style = MaterialTheme.typography.titleMedium)
                        if (discoveredHosts.isEmpty()) {
                            Text(
                                "Listening via mDNS & UDP broadcast...",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        } else {
                                discoveredHosts.forEach { host ->
                                    val isCurrent = sessionState.connected && sessionState.peerDeviceId == host.deviceId
                                    val isTrusted = trustedPeers.any { it.deviceId == host.deviceId }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Column(modifier = Modifier.weight(1f)) {
                                            Text(host.deviceName, style = MaterialTheme.typography.bodyLarge)
                                            Text("${host.ip}:${host.port}", style = MaterialTheme.typography.bodySmall)
                                        }
                                        when {
                                            isCurrent -> Text(
                                                "Connected",
                                                style = MaterialTheme.typography.labelLarge,
                                                color = MaterialTheme.colorScheme.primary
                                            )
                                            isTrusted -> OutlinedButton(onClick = {
                                                service?.session?.pairWithPin(
                                                    scope, host.ip, host.port, "", host.spkiSha256
                                                ) { res ->
                                                    scope.launch {
                                                        onBanner(res.fold({ it }, { "Connect failed: ${it.message}" }))
                                                    }
                                                }
                                            }) { Text("Reconnect", maxLines = 1) }
                                            else -> Button(onClick = {
                                                dialogPin = ""
                                                pinDialogHost = host
                                            }) { Text("Pair", maxLines = 1) }
                                        }
                                    }
                                }
                        }
                    }
                }
            }

            item(key = "manual") {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Direct USB / Manual IP Pair", style = MaterialTheme.typography.titleMedium)
                        OutlinedTextField(
                            value = manualIp,
                            onValueChange = { manualIp = it },
                            label = { Text("Host IP (127.0.0.1 for USB)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = manualPort,
                                onValueChange = { manualPort = it },
                                label = { Text("Port") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = manualPin,
                                onValueChange = { manualPin = it },
                                label = { Text("6-Digit PIN") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                        }
                        Button(onClick = {
                            service?.session?.pairWithPin(
                                scope, manualIp.trim(), manualPort.toIntOrNull() ?: 53317, manualPin.trim(), null
                            ) { res ->
                                scope.launch {
                                    onBanner(res.fold({ it }, { "Connect failed: ${it.message}" }))
                                }
                            }
                        }) { Text("Connect") }
                    }
                }
            }
        }
    }
    // Keep callback params referenced cleanly without cluttering Home with redundant bottom-bar buttons
    @Suppress("UNUSED_EXPRESSION")
    listOf(onOpenDock, onOpenTrackpad, onOpenFeatures)
}
