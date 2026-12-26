package io.bridgerdroid.app.tiles

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.ui.MainActivity

/**
 * Additional Quick Settings Tiles: Lock PC, Mute PC Mic, Open Desk Stand.
 */
class LockPcTileService : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = "Lock PC"
            updateTile()
        }
    }

    override fun onClick() {
        val intent = Intent(this, BridgeForegroundService::class.java).setAction(
            BridgeForegroundService.ACTION_LOCK_PC
        )
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent)
            else startService(intent)
        }
        Toast.makeText(this, "Sent Lock PC command", Toast.LENGTH_SHORT).show()
    }
}

class MutePcMicTileService : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = "Mute PC Mic"
            updateTile()
        }
    }

    override fun onClick() {
        val intent = Intent(this, BridgeForegroundService::class.java).setAction(
            BridgeForegroundService.ACTION_MUTE_PC_MIC
        )
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent)
            else startService(intent)
        }
        Toast.makeText(this, "Toggled PC mic mute", Toast.LENGTH_SHORT).show()
    }
}

class DeskStandTileService : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = "Desk Stand"
            updateTile()
        }
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    override fun onClick() {
        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            putExtra("open_tab", "desk_stand")
        }
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val pi = android.app.PendingIntent.getActivity(
                    this, 44, intent,
                    android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT
                )
                startActivityAndCollapse(pi)
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(intent)
            }
        }
    }
}
