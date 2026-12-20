package io.bridgerdroid.app.core

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

object WakeOnLan {
    fun sendMagicPacket(macStr: String, broadcastIp: String = "255.255.255.255"): Result<Unit> = runCatching {
        val clean = macStr.trim().replace(":", "").replace("-", "").replace(".", "")
        require(clean.length == 12) { "Enter a valid 12-hex MAC address (e.g. AA:BB:CC:DD:EE:FF)" }
        val macBytes = ByteArray(6) { i ->
            clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
        val packet = ByteArray(6 + 16 * 6)
        for (i in 0 until 6) packet[i] = 0xFF.toByte()
        for (i in 0 until 16) {
            System.arraycopy(macBytes, 0, packet, 6 + i * 6, 6)
        }
        val addr = InetAddress.getByName(broadcastIp.ifBlank { "255.255.255.255" })
        DatagramSocket().use { sock ->
            sock.broadcast = true
            sock.send(DatagramPacket(packet, packet.size, addr, 9))
            sock.send(DatagramPacket(packet, packet.size, addr, 7))
        }
        DiagnosticsLog.info("WoL", "Sent Wake-on-LAN magic packet to $macStr via $broadcastIp")
    }
}
