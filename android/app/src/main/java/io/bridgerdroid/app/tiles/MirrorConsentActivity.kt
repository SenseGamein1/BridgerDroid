package io.bridgerdroid.app.tiles

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.os.IBinder
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import io.bridgerdroid.app.service.BridgeForegroundService

/**
 * Translucent prompt activity to obtain Android MediaProjection consent for hardware screen mirroring.
 */
class MirrorConsentActivity : ComponentActivity() {
    private var serviceRef: BridgeForegroundService? = null
    private var bound = false

    private val conn = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            serviceRef = (binder as? BridgeForegroundService.LocalBinder)?.service()
            bound = true
            launchProjectionPrompt()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            serviceRef = null
            bound = false
        }
    }

    private val projectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        val data = res.data
        if (res.resultCode == Activity.RESULT_OK && data != null) {
            // Android 14/15/16 requires mediaProjection FGS running BEFORE getMediaProjection()!
            val mirrorMod = serviceRef?.mirrorModule
            io.bridgerdroid.app.service.MirrorForegroundService.onStopRequested = {
                mirrorMod?.stopMirroring()
            }
            var delivered = false
            val deliver = {
                if (!delivered) {
                    delivered = true
                    mirrorMod?.onConsentGranted(lifecycleScope, res.resultCode, data)
                    cleanupAndFinish()
                }
            }
            io.bridgerdroid.app.service.MirrorForegroundService.start(applicationContext) {
                runOnUiThread { deliver() }
            }
        } else {
            cleanupAndFinish()
        }
    }

    override fun onDestroy() {
        if (bound) {
            runCatching { unbindService(conn) }
            bound = false
        }
        serviceRef = null
        super.onDestroy()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        runCatching { (getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager).cancel(1004) }
        BridgeForegroundService.start(this)
        bindService(Intent(this, BridgeForegroundService::class.java), conn, Context.BIND_AUTO_CREATE)
    }

    private fun launchProjectionPrompt() {
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
        if (mgr == null) {
            cleanupAndFinish()
            return
        }
        runCatching {
            projectionLauncher.launch(mgr.createScreenCaptureIntent())
        }.onFailure {
            cleanupAndFinish()
        }
    }

    private fun cleanupAndFinish() {
        if (bound) {
            runCatching { unbindService(conn) }
            bound = false
        }
        finish()
    }
}
