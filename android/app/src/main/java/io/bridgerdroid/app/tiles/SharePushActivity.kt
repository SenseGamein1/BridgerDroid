package io.bridgerdroid.app.tiles

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.widget.Toast
import androidx.activity.ComponentActivity
import io.bridgerdroid.app.service.BridgeForegroundService

class SharePushActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val sharedText = intent?.getStringExtra(Intent.EXTRA_TEXT)
        val sharedUri: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(Intent.EXTRA_STREAM)
        }

        if (sharedText.isNullOrBlank() && sharedUri == null) {
            finish()
            return
        }

        BridgeForegroundService.start(this)
        val conn = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                val svc = (binder as? BridgeForegroundService.LocalBinder)?.service()
                val ok = when {
                    sharedUri != null -> svc?.sendSharedUri(sharedUri) == true
                    !sharedText.isNullOrBlank() -> svc?.pushTextFromShare(sharedText) == true
                    else -> false
                }
                Toast.makeText(
                    this@SharePushActivity,
                    if (ok) "Sent to PC via BridgerDroid" else "PC is not connected",
                    Toast.LENGTH_SHORT
                ).show()
                runCatching { unbindService(this) }
                finish()
            }

            override fun onServiceDisconnected(name: ComponentName?) {}
        }
        bindService(Intent(this, BridgeForegroundService::class.java), conn, Context.BIND_AUTO_CREATE)
    }
}
