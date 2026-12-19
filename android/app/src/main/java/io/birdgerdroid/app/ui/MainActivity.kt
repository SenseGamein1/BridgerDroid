package io.birdgerdroid.app.ui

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
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import io.birdgerdroid.app.core.DiscoveredHost
import io.birdgerdroid.app.core.SessionState
import io.birdgerdroid.app.service.BridgeForegroundService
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
            BirdgerDroidTheme {
                BirdgerDroidApp(service = serviceState)
            }
        }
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
private fun BirdgerDroidApp(service: BridgeForegroundService?) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var tab by remember { mutableStateOf(NavTab.CONNECT) }
    var showQrScanner by remember { mutableStateOf(false) }
    var bannerMessage by remember { mutableStateOf<String?>(null) }

    val cameraLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) showQrScanner = true
        else bannerMessage = "Camera permission is required to scan the QR code."
    }

    val notifLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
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
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets.safeDrawing,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                ),
                title = { Text("BirdgerDroid", fontWeight = FontWeight.SemiBold) },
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
        },
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                NavigationBarItem(
                    selected = tab == NavTab.CONNECT,
                    onClick = { tab = NavTab.CONNECT },
                    icon = { Icon(Icons.Default.Link, contentDescription = null) },
                    label = { Text(NavTab.CONNECT.label) }
                )
                NavigationBarItem(
                    selected = tab == NavTab.DOCK,
                    onClick = { tab = NavTab.DOCK },
                    icon = { Icon(Icons.Default.Dashboard, contentDescription = null) },
                    label = { Text(NavTab.DOCK.label) }
                )
                NavigationBarItem(
                    selected = tab == NavTab.TRACKPAD,
                    onClick = { tab = NavTab.TRACKPAD },
                    icon = { Icon(Icons.Default.TouchApp, contentDescription = null) },
                    label = { Text(NavTab.TRACKPAD.label) }
                )
                NavigationBarItem(
                    selected = tab == NavTab.FEATURES,
                    onClick = { tab = NavTab.FEATURES },
                    icon = { Icon(Icons.Default.Apps, contentDescription = null) },
                    label = { Text(NavTab.FEATURES.label) }
                )
                NavigationBarItem(
                    selected = tab == NavTab.MORE,
                    onClick = { tab = NavTab.MORE },
                    icon = { Icon(Icons.Default.HealthAndSafety, contentDescription = null) },
                    label = { Text(NavTab.MORE.label) }
                )
            }
        }
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            AnimatedVisibility(visible = bannerMessage != null) {
                bannerMessage?.let { msg ->
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 6.dp),
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(
                            containerColor = MaterialTheme.colorScheme.primaryContainer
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
                                color = MaterialTheme.colorScheme.onPrimaryContainer
                            )
                            TextButton(onClick = { bannerMessage = null }) { Text("OK") }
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
                        onOpenDock = { tab = NavTab.DOCK },
                        onOpenTrackpad = { tab = NavTab.TRACKPAD },
                        onOpenFeatures = { tab = NavTab.FEATURES },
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
                        onBanner = { bannerMessage = it }
                    )

                    NavTab.TRACKPAD -> TrackpadScreen(
                        service = service,
                        onBanner = { bannerMessage = it }
                    )

                    NavTab.FEATURES -> FeaturesScreen(
                        service = service,
                        onOpenDock = { tab = NavTab.DOCK },
                        onOpenTrackpad = { tab = NavTab.TRACKPAD },
                        onOpenClipboard = { tab = NavTab.MORE },
                        onOpenHealth = { tab = NavTab.MORE }
                    )

                    NavTab.MORE -> PermissionHealthScreen(
                        service = service,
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

@Composable
private fun StatusChip(connected: Boolean, label: String, onClick: () -> Unit) {
    val pulse = rememberInfiniteTransition(label = "pulse")
    val alpha by pulse.animateFloat(
        initialValue = 1f,
        targetValue = 0.35f,
        animationSpec = infiniteRepeatable(tween(1100), RepeatMode.Reverse),
        label = "dot_alpha"
    )
    AssistChip(
        onClick = onClick,
        shape = RoundedCornerShape(999.dp),
        colors = AssistChipDefaults.assistChipColors(
            containerColor = if (connected) MaterialTheme.colorScheme.primaryContainer
            else MaterialTheme.colorScheme.surfaceContainerHigh
        ),
        leadingIcon = {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .graphicsLayer { this.alpha = if (connected) 1f else alpha }
                    .clip(CircleShape)
                    .background(
                        if (connected) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.onSurfaceVariant
                    )
            )
        },
        label = { Text(label) }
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
    val scope = rememberCoroutineScope()
    val discoveredHosts by (service?.discovery?.hosts?.collectAsState() ?: remember {
        mutableStateOf(emptyList())
    })
    var manualIp by remember { mutableStateOf("127.0.0.1") }
    var manualPort by remember { mutableStateOf("53317") }
    var manualPin by remember { mutableStateOf("") }
    var pinDialogHost by remember { mutableStateOf<DiscoveredHost?>(null) }
    var dialogPin by remember { mutableStateOf("") }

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
                    Text(
                        if (sessionState.connected) "Connected to ${sessionState.peerName}" else "Quick Pair",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (sessionState.connected) {
                        Text(
                            "Transport: ${sessionState.transport} · RTT: ${sessionState.rttMs ?: "--"} ms · All features ready",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = onOpenDock) { Text("PC Dock") }
                            OutlinedButton(onClick = onOpenTrackpad) { Text("Trackpad") }
                            OutlinedButton(onClick = onOpenFeatures) { Text("All") }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = { service?.commsModule?.stopRinging() }) { Text("Stop Ring") }
                            TextButton(onClick = { service?.session?.disconnect() }) { Text("Disconnect") }
                        }
                    } else {
                        Text(
                            "Runs automatically on boot. Scan the QR code on BirdgerDroid Desktop or pair over USB ADB.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Button(onClick = onScanQr) {
                            Icon(Icons.Default.QrCodeScanner, contentDescription = null)
                            Spacer(Modifier.width(8.dp))
                            Text("Scan Desktop QR Code")
                        }
                    }
                }
            }
        }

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
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(host.deviceName, style = MaterialTheme.typography.bodyLarge)
                                    Text("${host.ip}:${host.port}", style = MaterialTheme.typography.bodySmall)
                                }
                                Button(onClick = {
                                    dialogPin = ""
                                    pinDialogHost = host
                                }) { Text("Pair") }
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
