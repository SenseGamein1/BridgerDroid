package io.bridgerdroid.app.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import io.bridgerdroid.app.R
import io.bridgerdroid.app.ui.MainActivity

/**
 * Dedicated Android 14/15/16-compliant mediaProjection foreground service.
 * Started strictly AFTER the user grants the MediaProjection consent dialog so
 * BridgerDroid NEVER crashes on launch or boot with SecurityException!
 */
class MirrorForegroundService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            mgr.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    "BridgerDroid Screen Mirroring",
                    NotificationManager.IMPORTANCE_LOW
                ).apply { setShowBadge(false) }
            )
        }
    }

    @android.annotation.SuppressLint("ForegroundServiceType")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            isForegroundReady = false
            onStopRequested?.invoke()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        val notif = buildNotification()
        runCatching {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            } else 0
            ServiceCompat.startForeground(this, NOTIF_ID, notif, type)
            isForegroundReady = true
            val cb = onForegroundReady
            onForegroundReady = null
            cb?.invoke()
        }.onFailure {
            isForegroundReady = false
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        isForegroundReady = false
        onForegroundReady = null
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stop = PendingIntent.getService(
            this, 1, Intent(this, MirrorForegroundService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_bridge)
            .setContentTitle("BridgerDroid · Screen Mirroring Active")
            .setContentText("Streaming screen to PC")
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(open)
            .addAction(0, "Stop Mirroring", stop)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "bridgerdroid_mirror"
        private const val NOTIF_ID = 1003
        const val ACTION_STOP = "io.bridgerdroid.app.STOP_MIRROR_FGS"
        @Volatile var isForegroundReady: Boolean = false
        @Volatile var onStopRequested: (() -> Unit)? = null
        @Volatile var onForegroundReady: (() -> Unit)? = null

        fun start(context: Context, onReady: (() -> Unit)? = null) {
            if (onReady != null) {
                if (isForegroundReady) {
                    onReady()
                } else {
                    onForegroundReady = onReady
                }
            }
            val intent = Intent(context, MirrorForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun stop(context: Context) {
            isForegroundReady = false
            onForegroundReady = null
            context.stopService(Intent(context, MirrorForegroundService::class.java))
        }
    }
}
