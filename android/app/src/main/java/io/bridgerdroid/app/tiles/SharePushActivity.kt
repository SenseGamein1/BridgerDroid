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
import androidx.lifecycle.lifecycleScope
import io.bridgerdroid.app.core.OfflineQueue
import io.bridgerdroid.app.service.BridgeForegroundService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SharePushActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val sharedText = intent?.getStringExtra(Intent.EXTRA_TEXT)
        val sharedUris = extractSharedUris(intent)

        if (sharedText.isNullOrBlank() && sharedUris.isEmpty()) {
            finish()
            return
        }

        BridgeForegroundService.start(this)
        val conn = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                val svc = (binder as? BridgeForegroundService.LocalBinder)?.service()
                val connRef = this
                lifecycleScope.launch {
                    // Stage all shared content:// URIs on IO thread BEFORE calling finish() so Android
                    // never revokes FLAG_GRANT_READ_URI_PERMISSION mid-transfer!
                    val msg = withContext(Dispatchers.IO) {
                        val connected = svc?.session?.state?.value?.connected == true
                        when {
                            sharedUris.isNotEmpty() && connected -> {
                                var okCount = 0
                                for (u in sharedUris) {
                                    if (svc?.sendSharedUri(u) == true) okCount++
                                }
                                if (okCount > 0) {
                                    val label = if (okCount == 1) "file" else "$okCount files"
                                    "Sending $label to PC → Downloads\\BridgerDroid"
                                } else {
                                    "Could not read shared file — try sending from inside BridgerDroid"
                                }
                            }
                            sharedUris.isNotEmpty() -> {
                                sharedUris.forEach {
                                    OfflineQueue.enqueue(this@SharePushActivity, "uri", it.toString())
                                }
                                "PC offline — queued ${sharedUris.size} file(s) for reconnect"
                            }
                            !sharedText.isNullOrBlank() && connected -> {
                                if (svc?.pushTextFromShare(sharedText) == true) "Sent to PC clipboard via BridgerDroid"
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
                    }
                    Toast.makeText(this@SharePushActivity, msg, Toast.LENGTH_LONG).show()
                    runCatching { unbindService(connRef) }
                    finish()
                }
            }

            override fun onServiceDisconnected(name: ComponentName?) {}
        }
        bindService(Intent(this, BridgeForegroundService::class.java), conn, Context.BIND_AUTO_CREATE)
    }

    private fun extractSharedUris(intent: Intent?): List<Uri> {
        if (intent == null) return emptyList()
        val list = ArrayList<Uri>()
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val multi: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            }
            if (multi != null) list.addAll(multi)
        } else {
            val single: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (single != null) list.add(single)
        }
        return list
    }
}
