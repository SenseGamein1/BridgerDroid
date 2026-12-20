package io.bridgerdroid.app.tiles

import android.content.Context
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.widget.Toast
import io.bridgerdroid.app.core.WakeOnLan
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class WakePcTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        val mac = getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
            .getString("pc_mac_address", "").orEmpty()
        qsTile?.apply {
            state = if (mac.isNotBlank()) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            label = "Wake PC"
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        val prefs = getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
        val mac = prefs.getString("pc_mac_address", "").orEmpty()
        val bcast = prefs.getString("pc_wol_broadcast", "255.255.255.255").orEmpty()
        if (mac.isBlank()) {
            Toast.makeText(this, "Pair PC once to auto-save MAC address for Wake-on-LAN", Toast.LENGTH_SHORT).show()
            return
        }
        CoroutineScope(Dispatchers.IO).launch {
            val res = WakeOnLan.sendMagicPacket(mac, bcast)
            launch(Dispatchers.Main) {
                Toast.makeText(
                    this@WakePcTileService,
                    if (res.isSuccess) "Magic packet sent to PC!" else "WoL failed: ${res.exceptionOrNull()?.message}",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }
    }
}
