package io.bridgerdroid.app.service

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkRequest
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.SystemClock
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import io.bridgerdroid.app.R
import io.bridgerdroid.app.core.OfflineQueue
import io.bridgerdroid.app.core.WakeOnLan
import io.bridgerdroid.app.proto.PowerAction
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.DiscoveryManager
import io.bridgerdroid.app.core.EditionCapabilities
import io.bridgerdroid.app.core.IdentityManager
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.core.UpdateChecker
import io.bridgerdroid.app.modules.AudioRelayModule
import io.bridgerdroid.app.modules.CameraStreamModule
import io.bridgerdroid.app.modules.ClipboardModule
import io.bridgerdroid.app.modules.CommsModule
import io.bridgerdroid.app.modules.DockModule
import io.bridgerdroid.app.modules.GalleryModule
import io.bridgerdroid.app.modules.MicModule
import io.bridgerdroid.app.modules.MirrorModule
import io.bridgerdroid.app.modules.TransferModule
import io.bridgerdroid.app.tiles.ClipboardGrabActivity
import io.bridgerdroid.app.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

class BridgeForegroundService : Service() {
    inner class LocalBinder : Binder() {
        fun service(): BridgeForegroundService = this@BridgeForegroundService
    }

    private val binder = LocalBinder()
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    lateinit var identity: IdentityManager
        private set
    lateinit var discovery: DiscoveryManager
        private set
    lateinit var session: SessionClient
        private set
    lateinit var clipboardModule: ClipboardModule
        private set
    lateinit var transferModule: TransferModule
        private set
    lateinit var galleryModule: GalleryModule
        private set
    lateinit var commsModule: CommsModule
        private set
    lateinit var dockModule: DockModule
        private set
    lateinit var micModule: MicModule
        private set
    lateinit var audioRelayModule: AudioRelayModule
        private set
    lateinit var cameraStreamModule: CameraStreamModule
        private set
    lateinit var mirrorModule: MirrorModule
        private set
    lateinit var moduleManager: ModuleManager
        private set

    private val _minimizeNotif = MutableStateFlow(false)
    val minimizeNotif: StateFlow<Boolean> = _minimizeNotif.asStateFlow()

    private val _connectionAlertsEnabled = MutableStateFlow(true)
    val connectionAlertsEnabled: StateFlow<Boolean> = _connectionAlertsEnabled.asStateFlow()

    @Volatile private var userStopped = false
    @Volatile private var lastConnectedState: Boolean? = null
    @Volatile private var lastPeerName: String = "PC"
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onCreate() {
        super.onCreate()
        identity = IdentityManager.fromContext(this)
        discovery = DiscoveryManager(this, identity.deviceId)
        session = SessionClient(identity)
        clipboardModule = ClipboardModule(this, identity, session)
        transferModule = TransferModule(this, session)
        galleryModule = GalleryModule(this, session, transferModule)
        commsModule = CommsModule(this, session)
        dockModule = DockModule(session)
        micModule = MicModule(this, session)
        audioRelayModule = AudioRelayModule(session)
        cameraStreamModule = CameraStreamModule(this, session)
        mirrorModule = MirrorModule(this, session)
        clipboardModule.onBackgroundSyncedToast = { msg ->
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                runCatching { android.widget.Toast.makeText(applicationContext, msg, android.widget.Toast.LENGTH_SHORT).show() }
            }
        }
        dockModule.onTabHandoff = { url, title, openImmediately ->
            val label = title.ifBlank { if (url.contains(":53326")) "PC Second Screen" else "Link from PC" }
            if (openImmediately) {
                val opened = runCatching {
                    val i = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(i)
                    true
                }.getOrDefault(false)
                if (!opened) {
                    postOpenUrlNotification(label, url)
                } else if (url.contains(":53326")) {
                    postOpenUrlNotification(label, url)
                }
            } else {
                postOpenUrlNotification(label, url)
            }
        }
        EditionCapabilities.initTermux(this, session, clipboardModule)
        val prefs = getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
        _minimizeNotif.value = prefs.getBoolean("minimize_persistent_notif", false)
        _connectionAlertsEnabled.value = prefs.getBoolean("connection_alerts_enabled", true)

        moduleManager = ModuleManager { key, enabled ->
            when (key) {
                "clipboard" -> if (enabled) clipboardModule.start(serviceScope) else clipboardModule.stop()
                "gallery" -> if (enabled) galleryModule.start(serviceScope) else galleryModule.stop()
                "calls_sms", "notifications" -> if (enabled) commsModule.start(serviceScope)
                "pc_dock", "peripherals" -> if (enabled) dockModule.start(serviceScope)
                "mic_only" -> if (enabled) micModule.startListener(serviceScope) else micModule.stopAll()
                "audio_relay" -> if (enabled) audioRelayModule.startListener(serviceScope) else audioRelayModule.stopAll()
                "virtual_camera" -> if (enabled) cameraStreamModule.startListener(serviceScope) else cameraStreamModule.stopAll()
                "screen_mirror" -> if (enabled) mirrorModule.startListener(serviceScope) else mirrorModule.stopAll()
                "termux_hooks" -> if (enabled) EditionCapabilities.startTermux(serviceScope) else EditionCapabilities.stopTermux()
            }
        }

        ensureChannels()
        startForegroundSafely(buildNotification("Always Ready · Waiting for PC"))

        discovery.start(serviceScope)
        session.startAutoReconnect(serviceScope, discovery)
        transferModule.start(serviceScope)
        if (moduleManager.isEnabled("clipboard")) clipboardModule.start(serviceScope)
        if (moduleManager.isEnabled("gallery")) galleryModule.start(serviceScope)
        // Always start commsModule so Find My Phone, Ringer, DND, Telemetry & PC media work in BOTH editions!
        commsModule.start(serviceScope)
        if (moduleManager.isEnabled("pc_dock") || moduleManager.isEnabled("peripherals")) {
            dockModule.start(serviceScope)
        }
        if (moduleManager.isEnabled("mic_only")) {
            micModule.startListener(serviceScope)
        }
        if (moduleManager.isEnabled("audio_relay")) {
            audioRelayModule.startListener(serviceScope)
        }
        if (moduleManager.isEnabled("virtual_camera")) {
            cameraStreamModule.startListener(serviceScope)
        }
        if (moduleManager.isEnabled("screen_mirror")) {
            mirrorModule.startListener(serviceScope)
        }
        if (moduleManager.isEnabled("termux_hooks")) {
            EditionCapabilities.startTermux(serviceScope)
        }

        EditionCapabilities.bindNotificationCallbacks(
            onOtp = { otp ->
                if (moduleManager.isEnabled("otp_bridge")) {
                    clipboardModule.sendOtpAlert(serviceScope, otp)
                }
            },
            onEvent = { event ->
                if (moduleManager.isEnabled("notifications") && session.state.value.connected) {
                    session.sendEnvelope(serviceScope) {
                        setNotificationEvent(event)
                    }
                    true
                } else {
                    false
                }
            }
        )

        serviceScope.launch {
            session.state.collectLatest { st ->
                if (st.peerMacAddress.isNotBlank()) {
                    getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
                        .edit()
                        .putString("pc_mac_address", st.peerMacAddress)
                        .apply()
                }
                if (!st.peerName.isNullOrBlank()) {
                    lastPeerName = st.peerName
                }
                val text = if (st.connected) {
                    "Connected to ${st.peerName} (${st.transport})"
                } else {
                    "Always Ready · Listening for USB or LAN"
                }
                val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                mgr.notify(NOTIF_ID, buildNotification(text))

                val prev = lastConnectedState
                if (prev != st.connected) {
                    lastConnectedState = st.connected
                    if (st.connected) {
                        flushOfflineQueue()
                        requestNotifListenerRebind()
                        reportCapabilitiesNow()
                    }
                    // Fire single Connected / Disconnected alert when enabled
                    if (_connectionAlertsEnabled.value && (prev != null || st.connected)) {
                        if (st.connected) {
                            postConnectionEventNotification(
                                "Connected to ${st.peerName ?: lastPeerName}",
                                "Linked via ${st.transport}"
                            )
                        } else if (prev == true) {
                            postConnectionEventNotification(
                                "Disconnected from $lastPeerName",
                                st.lastError?.takeIf { it.isNotBlank() } ?: "Waiting to reconnect..."
                            )
                        }
                    }
                }
            }
        }
        DiagnosticsLog.info("Service", "BridgeForegroundService started (all enabled modules live)")
        requestNotifListenerRebind()
        registerNetworkWake()
        startBackgroundUpdatePing()
    }

    private fun startBackgroundUpdatePing() {
        serviceScope.launch(Dispatchers.IO) {
            delay(45_000L)
            while (true) {
                val p = getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
                if (p.getBoolean("auto_update_check", true)) {
                    val info = runCatching { UpdateChecker.checkLatest(applicationContext) }.getOrNull()
                    if (info != null && info.updateAvailable && info.latestVersion.isNotBlank()) {
                        val lastPinged = p.getString("last_pinged_update_ver", "")
                        if (info.latestVersion != lastPinged) {
                            p.edit().putString("last_pinged_update_ver", info.latestVersion).apply()
                            postUpdateAvailableNotification(info.latestVersion, info.releaseUrl)
                        }
                    }
                }
                delay(24L * 60L * 60L * 1000L)
            }
        }
    }

    private fun postOpenUrlNotification(title: String, url: String) {
        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val openIntent = PendingIntent.getActivity(
            this,
            6,
            Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notif = NotificationCompat.Builder(this, CHANNEL_ID_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_bridge)
            .setContentTitle(title)
            .setContentText("Tap to open $url")
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(openIntent)
            .build()
        runCatching { mgr.notify(1004, notif) }
    }

    private fun postUpdateAvailableNotification(latestVersion: String, releaseUrl: String) {
        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val viewIntent = PendingIntent.getActivity(
            this,
            5,
            Intent(Intent.ACTION_VIEW, Uri.parse(releaseUrl)),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notif = NotificationCompat.Builder(this, CHANNEL_ID_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_bridge)
            .setContentTitle("BridgerDroid v$latestVersion available")
            .setContentText("Tap to download the latest release.")
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(viewIntent)
            .build()
        runCatching { mgr.notify(UPDATE_NOTIF_ID, notif) }
    }

    private fun requestNotifListenerRebind() {
        EditionCapabilities.requestNotificationListenerRebind(this)
    }

    fun reportCapabilitiesNow() {
        if (!session.state.value.connected) return
        val body = org.json.JSONObject().apply {
            put("edition", if (io.bridgerdroid.app.BuildConfig.IS_FULL_EDITION) "full" else "standard")
            put("accessibility_enabled", EditionCapabilities.isAccessibilityEnabled(this@BridgeForegroundService))
            put("notif_listener_enabled", EditionCapabilities.isNotificationListenerEnabled(this@BridgeForegroundService))
            put("overlay_enabled", EditionCapabilities.canDrawOverlays(this@BridgeForegroundService))
            put("read_logs_granted", EditionCapabilities.hasReadLogsPermission(this@BridgeForegroundService))
            put("sms_granted", EditionCapabilities.hasSmsPermission(this@BridgeForegroundService))
            put("sdk_int", Build.VERSION.SDK_INT)
        }.toString()
        session.sendEnvelope(serviceScope) {
            setLinkNotice(
                io.bridgerdroid.app.proto.LinkNotice.newBuilder()
                    .setKind("peer_capabilities")
                    .setTitle("Android Capabilities")
                    .setBody(body)
            )
        }
    }

    private fun registerNetworkWake() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                session.nudgeReconnect()
            }
        }
        networkCallback = cb
        runCatching {
            cm.registerNetworkCallback(NetworkRequest.Builder().build(), cb)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                userStopped = true
                session.disconnect()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_STOP_MEDIA_STREAMS -> {
                micModule.stopStreaming()
                cameraStreamModule.stopStreaming()
                audioRelayModule.stopAll()
                mirrorModule.stopMirroring()
            }
            ACTION_STOP_RINGING -> commsModule.stopRinging()
            ACTION_PUSH_CLIPBOARD -> clipboardModule.pushCurrentClipboard(serviceScope)
            ACTION_LOCK_PC -> dockModule.sendPower(serviceScope, PowerAction.POWER_LOCK)
            ACTION_MUTE_PC_MIC -> dockModule.triggerTile(
                serviceScope,
                io.bridgerdroid.app.modules.DockTileUi("qs_mute_mic", "Mute Mic", "mic-off", "#DC2626", "hotkey", "Ctrl+Shift+M")
            )
            ACTION_WAKE_PC -> {
                val prefs = getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
                val mac = prefs.getString("pc_mac_address", "").orEmpty()
                val bcast = prefs.getString("pc_wol_broadcast", "255.255.255.255").orEmpty()
                if (mac.isNotBlank()) {
                    serviceScope.launch(Dispatchers.IO) { WakeOnLan.sendMagicPacket(mac, bcast) }
                }
            }
        }
        userStopped = false
        return START_STICKY
    }

    private fun flushOfflineQueue() {
        val pending = OfflineQueue.list(this)
        if (pending.isEmpty()) return
        OfflineQueue.clear(this)
        serviceScope.launch(Dispatchers.IO) {
            pending.forEach { item ->
                when (item.kind) {
                    "url" -> dockModule.sendTabUrl(serviceScope, item.value)
                    "uri" -> runCatching { transferModule.sendContentUri(serviceScope, Uri.parse(item.value)) }
                    else -> clipboardModule.pushText(serviceScope, item.value)
                }
            }
            DiagnosticsLog.info("OfflineQueue", "Delivered ${pending.size} queued item(s) to PC!")
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (!userStopped) {
            // Keep BridgerDroid alive even when swiped away from Recents (API 26+ requires getForegroundService)
            runCatching {
                val restartRaw = Intent(applicationContext, BridgeForegroundService::class.java)
                val restartIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    PendingIntent.getForegroundService(
                        this,
                        99,
                        restartRaw,
                        PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
                    )
                } else {
                    PendingIntent.getService(
                        this,
                        99,
                        restartRaw,
                        PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
                    )
                }
                val am = getSystemService(Context.ALARM_SERVICE) as AlarmManager
                am.set(
                    AlarmManager.ELAPSED_REALTIME_WAKEUP,
                    SystemClock.elapsedRealtime() + 1200L,
                    restartIntent
                )
            }
        }
    }

    fun setConnectionAlertsEnabled(enabled: Boolean) {
        _connectionAlertsEnabled.value = enabled
        getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
            .edit()
            .putBoolean("connection_alerts_enabled", enabled)
            .apply()
    }

    fun pushClipboardFromTrigger(): Boolean = clipboardModule.pushCurrentClipboard(serviceScope)
    fun pushTextFromShare(text: String): Boolean = clipboardModule.pushText(serviceScope, text)
    fun sendSharedUri(uri: Uri): Boolean = transferModule.sendContentUri(serviceScope, uri) != null
    fun startMicStream(): Boolean = micModule.startStreaming(serviceScope)
    fun stopMicStream() = micModule.stopStreaming()

    fun setMinimizePersistentNotification(minimize: Boolean) {
        _minimizeNotif.value = minimize
        getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
            .edit()
            .putBoolean("minimize_persistent_notif", minimize)
            .apply()
        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val st = session.state.value
        val text = if (st.connected) "Connected to ${st.peerName} (${st.transport})"
        else "Always Ready · Listening for USB or LAN"
        mgr.notify(NOTIF_ID, buildNotification(text))
    }

    fun openPersistentNotifChannelSettings(context: Context) {
        val chId = if (_minimizeNotif.value) CHANNEL_ID_MIN else CHANNEL_ID
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                putExtra(Settings.EXTRA_CHANNEL_ID, chId)
            }
        } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
        }
        context.startActivity(intent)
    }

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onDestroy() {
        networkCallback?.let { cb ->
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            runCatching { cm?.unregisterNetworkCallback(cb) }
        }
        networkCallback = null
        EditionCapabilities.clearNotificationCallbacks()
        EditionCapabilities.stopTermux()
        mirrorModule.stopAll()
        cameraStreamModule.stopAll()
        audioRelayModule.stopAll()
        micModule.stopAll()
        dockModule.stop()
        commsModule.stop()
        galleryModule.stop()
        transferModule.stop()
        clipboardModule.stop()
        discovery.stop()
        session.disconnect()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun ensureChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            mgr.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    "BridgerDroid Connection",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Maintains background USB/LAN continuity session"
                    setShowBadge(false)
                }
            )
            mgr.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID_MIN,
                    "BridgerDroid Connection (Minimized)",
                    NotificationManager.IMPORTANCE_MIN
                ).apply {
                    description = "Ultra-quiet collapsed connection indicator (can also be toggled off in Android Settings)"
                    setShowBadge(false)
                }
            )
            mgr.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID_ALERTS,
                    "BridgerDroid Connection Alerts",
                    NotificationManager.IMPORTANCE_DEFAULT
                ).apply {
                    description = "One-shot Connected / Disconnected / Failure alerts"
                    setShowBadge(false)
                }
            )
        }
    }

    private fun postConnectionEventNotification(title: String, body: String) {
        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val openIntent = PendingIntent.getActivity(
            this, 3, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notif = NotificationCompat.Builder(this, CHANNEL_ID_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_bridge)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setOnlyAlertOnce(false)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(openIntent)
            .build()
        runCatching { mgr.notify(EVENT_NOTIF_ID, notif) }
    }

    private fun buildNotification(content: String): Notification {
        val minimized = _minimizeNotif.value
        val chId = if (minimized) CHANNEL_ID_MIN else CHANNEL_ID
        val openIntent = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val pushClipIntent = PendingIntent.getActivity(
            this,
            2,
            Intent(this, ClipboardGrabActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this, 1, Intent(this, BridgeForegroundService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val builder = NotificationCompat.Builder(this, chId)
            .setSmallIcon(R.drawable.ic_stat_bridge)
            .setContentTitle("BridgerDroid")
            .setContentText(content)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(if (minimized) NotificationCompat.PRIORITY_MIN else NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openIntent)
        if (!minimized) {
            val anyStream = micModule.state.value.streaming || cameraStreamModule.active.value || mirrorModule.active.value
            if (anyStream) {
                val stopStreamsIntent = PendingIntent.getService(
                    this, 4, Intent(this, BridgeForegroundService::class.java).setAction(ACTION_STOP_MEDIA_STREAMS),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
                )
                builder.addAction(0, "Stop Streams", stopStreamsIntent)
            } else {
                builder.addAction(0, "Sync Clipboard", pushClipIntent)
            }
            builder.addAction(0, "Stop", stopIntent)
        }
        return builder.build()
    }

    /**
     * Android 14/15/16-safe foreground start: explicitly requests ONLY CONNECTED_DEVICE
     * (never inherits camera/microphone/mediaProjection before runtime permission!).
     * Falls back cleanly to DATA_SYNC or plain startForeground on strict OEM ROMs.
     */
    @android.annotation.SuppressLint("ForegroundServiceType")
    private fun startForegroundSafely(notif: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val connectedOk = runCatching {
                ServiceCompat.startForeground(
                    this, NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
                )
                true
            }.getOrDefault(false)
            if (connectedOk) return
            val dataSyncOk = runCatching {
                ServiceCompat.startForeground(
                    this, NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
                true
            }.getOrDefault(false)
            if (dataSyncOk) return
        }
        runCatching { startForeground(NOTIF_ID, notif) }
            .onFailure { err ->
                DiagnosticsLog.warn("Service", "startForeground fallback skipped: ${err.message}")
            }
    }

    companion object {
        private const val CHANNEL_ID = "bridgerdroid_service"
        private const val CHANNEL_ID_MIN = "bridgerdroid_service_min"
        private const val CHANNEL_ID_ALERTS = "bridgerdroid_alerts"
        private const val NOTIF_ID = 1001
        private const val EVENT_NOTIF_ID = 1002
        private const val UPDATE_NOTIF_ID = 1003
        const val ACTION_STOP = "io.bridgerdroid.app.STOP_BRIDGE"
        const val ACTION_STOP_MEDIA_STREAMS = "io.bridgerdroid.app.STOP_MEDIA_STREAMS"
        const val ACTION_STOP_RINGING = "io.bridgerdroid.app.STOP_RINGING"
        const val ACTION_PUSH_CLIPBOARD = "io.bridgerdroid.app.PUSH_CLIPBOARD"
        const val ACTION_LOCK_PC = "io.bridgerdroid.app.LOCK_PC"
        const val ACTION_WAKE_PC = "io.bridgerdroid.app.WAKE_PC"
        const val ACTION_MUTE_PC_MIC = "io.bridgerdroid.app.MUTE_PC_MIC"

        fun start(context: Context) {
            val intent = Intent(context, BridgeForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }
}
