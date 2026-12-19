package io.birdgerdroid.app.tiles

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.IBinder
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import io.birdgerdroid.app.service.BridgeForegroundService

class ClipboardTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            state = Tile.STATE_ACTIVE
            label = "Push Clipboard"
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        BridgeForegroundService.start(this)
        val conn = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                val svc = (binder as? BridgeForegroundService.LocalBinder)?.service()
                val ok = svc?.pushClipboardFromTrigger() == true
                Toast.makeText(
                    this@ClipboardTileService,
                    if (ok) "Clipboard sent to PC" else "Clipboard empty or PC offline",
                    Toast.LENGTH_SHORT
                ).show()
                runCatching { unbindService(this) }
            }

            override fun onServiceDisconnected(name: ComponentName?) {}
        }
        bindService(Intent(this, BridgeForegroundService::class.java), conn, Context.BIND_AUTO_CREATE)
    }
}
