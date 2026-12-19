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
import io.birdgerdroid.app.modules.TransferModule
import io.birdgerdroid.app.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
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
    lateinit var moduleManager: ModuleManager
        private set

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

        moduleManager = ModuleManager { key, enabled ->
            when (key) {
                "clipboard" -> if (enabled) clipboardModule.start(serviceScope) else clipboardModule.stop()
                "gallery" -> if (enabled) galleryModule.start(serviceScope) else galleryModule.stop()
                "calls_sms", "notifications" -> if (enabled) commsModule.start(serviceScope)
                "pc_dock", "peripherals" -> if (enabled) dockModule.start(serviceScope)
            }
        }

        ensureChannel()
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

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onDestroy() {
        BridgeNotificationListener.onOtpDetected = null
        BridgeNotificationListener.onNotificationEvent = null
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

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "BirdgerDroid Connection",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Maintains background USB/LAN continuity session"
                setShowBadge(false)
            }
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            mgr.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(content: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val pushClipIntent = PendingIntent.getService(
            this, 2, Intent(this, BridgeForegroundService::class.java).setAction(ACTION_PUSH_CLIPBOARD),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this, 1, Intent(this, BridgeForegroundService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_bridge)
            .setContentTitle("BirdgerDroid")
            .setContentText(content)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openIntent)
            .addAction(0, "Push Clipboard", pushClipIntent)
            .addAction(0, "Stop", stopIntent)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "birdgerdroid_service"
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
