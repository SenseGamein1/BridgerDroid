package io.birdgerdroid.app.tiles

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.widget.Toast
import io.birdgerdroid.app.service.BridgeForegroundService

/**
 * Invisible 1-frame Activity that gains temporary foreground window focus on Android 10–13+
 * so manual Quick Settings / notification clipboard sync ALWAYS succeeds cleanly.
 */
class ClipboardGrabActivity : Activity() {
    private var handled = false
    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            val svc = (binder as? BridgeForegroundService.LocalBinder)?.service() ?: return
            Handler(Looper.getMainLooper()).postDelayed({
                if (!handled) {
                    handled = true
                    val ok = svc.pushClipboardFromTrigger()
                    Toast.makeText(
                        this@ClipboardGrabActivity,
                        if (ok) "Clipboard synced to PC" else "Clipboard empty or PC offline",
                        Toast.LENGTH_SHORT
                    ).show()
                    runCatching { unbindService(this) }
                    finish()
                }
            }, 80L)
        }

        override fun onServiceDisconnected(name: ComponentName?) {}
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        BridgeForegroundService.start(this)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && !handled) {
            bindService(
                Intent(this, BridgeForegroundService::class.java),
                connection,
                Context.BIND_AUTO_CREATE
            )
        }
    }

    override fun onDestroy() {
        runCatching { unbindService(connection) }
        super.onDestroy()
    }
}
