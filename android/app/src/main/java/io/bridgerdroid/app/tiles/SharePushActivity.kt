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
import io.bridgerdroid.app.core.OfflineQueue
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
                val connected = svc?.session?.state?.value?.connected == true
                val msg = when {
                    sharedUri != null && connected -> {
                        if (svc?.sendSharedUri(sharedUri) == true) "Sent file to PC via BridgerDroid"
                        else {
                            OfflineQueue.enqueue(this@SharePushActivity, "uri", sharedUri.toString())
                            "Saved to Deliver When Home queue"
                        }
                    }
                    sharedUri != null -> {
                        OfflineQueue.enqueue(this@SharePushActivity, "uri", sharedUri.toString())
                        "PC offline — saved to Deliver When Home queue"
                    }
                    !sharedText.isNullOrBlank() && connected -> {
                        if (svc?.pushTextFromShare(sharedText) == true) "Sent to PC via BridgerDroid"
                        else {
                            OfflineQueue.enqueue(
                                this@SharePushActivity,
                                if (sharedText.startsWith("http")) "url" else "text",
                                sharedText
                            )
                            "Saved to Deliver When Home queue"
                        }
                    }
                    !sharedText.isNullOrBlank() -> {
                        OfflineQueue.enqueue(
                            this@SharePushActivity,
                            if (sharedText.startsWith("http")) "url" else "text",
                            sharedText
                        )
                        "PC offline — saved to Deliver When Home queue"
                    }
                    else -> "Nothing to send"
                }
                Toast.makeText(this@SharePushActivity, msg, Toast.LENGTH_SHORT).show()
                runCatching { unbindService(this) }
                finish()
            }

            override fun onServiceDisconnected(name: ComponentName?) {}
        }
        bindService(Intent(this, BridgeForegroundService::class.java), conn, Context.BIND_AUTO_CREATE)
    }
}
