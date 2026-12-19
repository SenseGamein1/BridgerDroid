package io.birdgerdroid.app.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import androidx.core.app.NotificationCompat
import io.birdgerdroid.app.R
import io.birdgerdroid.app.core.DiagnosticsLog
import io.birdgerdroid.app.core.DiscoveryManager
import io.birdgerdroid.app.core.IdentityManager
import io.birdgerdroid.app.core.SessionClient
import io.birdgerdroid.app.modules.BridgeNotificationListener
import io.birdgerdroid.app.modules.ClipboardModule
import io.birdgerdroid.app.modules.CommsModule
import io.birdgerdroid.app.modules.DockModule
import io.birdgerdroid.app.modules.GalleryModule
import io.birdgerdroid.app.modules.MicModule
import io.birdgerdroid.app.modules.TransferModule
import io.birdgerdroid.app.tiles.ClipboardGrabActivity
import io.birdgerdroid.app.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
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
    lateinit var moduleManager: ModuleManager
        private set

    private val _minimizeNotif = MutableStateFlow(false)
    val minimizeNotif: StateFlow<Boolean> = _minimizeNotif.asStateFlow()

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
        val prefs = getSharedPreferences("birdgerdroid_prefs", Context.MODE_PRIVATE)
        _minimizeNotif.value = prefs.getBoolean("minimize_persistent_notif", false)

        moduleManager = ModuleManager { key, enabled ->
            when (key) {
                "clipboard" -> if (enabled) clipboardModule.start(serviceScope) else clipboardModule.stop()
                "gallery" -> if (enabled) galleryModule.start(serviceScope) else galleryModule.stop()
                "calls_sms", "notifications" -> if (enabled) commsModule.start(serviceScope)
                "pc_dock", "peripherals" -> if (enabled) dockModule.start(serviceScope)
                "mic_only" -> if (enabled) micModule.startListener(serviceScope) else micModule.stopAll()
            }
        }

        ensureChannels()
        startForeground(NOTIF_ID, buildNotification("Always Ready · Waiting for PC"))

        discovery.start(serviceScope)
        session.startAutoReconnect(serviceScope, discovery)
        transferModule.start(serviceScope)
        if (moduleManager.isEnabled("clipboard")) clipboardModule.start(serviceScope)
        if (moduleManager.isEnabled("gallery")) galleryModule.start(serviceScope)
        if (moduleManager.isEnabled("notifications") || moduleManager.isEnabled("calls_sms")) {
            commsModule.start(serviceScope)
        }
        if (moduleManager.isEnabled("pc_dock") || moduleManager.isEnabled("peripherals")) {
            dockModule.start(serviceScope)
        }
        if (moduleManager.isEnabled("mic_only")) {
            micModule.startListener(serviceScope)
        }

        BridgeNotificationListener.onOtpDetected = { otp ->
            if (moduleManager.isEnabled("otp_bridge")) {
                clipboardModule.sendOtpAlert(serviceScope, otp)
            }
        }
        BridgeNotificationListener.onNotificationEvent = { event ->
            if (moduleManager.isEnabled("notifications") && session.state.value.connected) {
                session.sendEnvelope(serviceScope) {
                    setNotificationEvent(event)
                }
                true
            } else {
                false
            }
        }

        serviceScope.launch {
            session.state.collectLatest { st ->
                val text = if (st.connected) {
                    "Connected to ${st.peerName} (${st.transport})"
                } else {
                    "Always Ready · Listening for USB or LAN"
                }
                val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                mgr.notify(NOTIF_ID, buildNotification(text))
            }
        }
        DiagnosticsLog.info("Service", "BridgeForegroundService started (all enabled modules live)")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                session.disconnect()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_PUSH_CLIPBOARD -> clipboardModule.pushCurrentClipboard(serviceScope)
        }
        return START_STICKY
    }

    fun pushClipboardFromTrigger(): Boolean = clipboardModule.pushCurrentClipboard(serviceScope)
    fun pushTextFromShare(text: String): Boolean = clipboardModule.pushText(serviceScope, text)
    fun sendSharedUri(uri: Uri): Boolean = transferModule.sendContentUri(serviceScope, uri) != null
    fun startMicStream(): Boolean = micModule.startStreaming(serviceScope)
    fun stopMicStream() = micModule.stopStreaming()

    fun setMinimizePersistentNotification(minimize: Boolean) {
        _minimizeNotif.value = minimize
        getSharedPreferences("birdgerdroid_prefs", Context.MODE_PRIVATE)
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
        BridgeNotificationListener.onOtpDetected = null
        BridgeNotificationListener.onNotificationEvent = null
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
                    "BirdgerDroid Connection",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Maintains background USB/LAN continuity session"
                    setShowBadge(false)
                }
            )
            mgr.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID_MIN,
                    "BirdgerDroid Connection (Minimized)",
                    NotificationManager.IMPORTANCE_MIN
                ).apply {
                    description = "Ultra-quiet collapsed connection indicator (can also be toggled off in Android Settings)"
                    setShowBadge(false)
                }
            )
        }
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
            .setContentTitle("BirdgerDroid")
            .setContentText(content)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(if (minimized) NotificationCompat.PRIORITY_MIN else NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openIntent)
        if (!minimized) {
            builder.addAction(0, "Sync Clipboard", pushClipIntent)
            builder.addAction(0, "Stop", stopIntent)
        }
        return builder.build()
    }

    companion object {
        private const val CHANNEL_ID = "birdgerdroid_service"
        private const val CHANNEL_ID_MIN = "birdgerdroid_service_min"
        private const val NOTIF_ID = 1001
        const val ACTION_STOP = "io.birdgerdroid.app.STOP_BRIDGE"
        const val ACTION_PUSH_CLIPBOARD = "io.birdgerdroid.app.PUSH_CLIPBOARD"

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
