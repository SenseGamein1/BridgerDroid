package io.bridgerdroid.app

import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.core.WireFrame
import io.bridgerdroid.app.proto.Envelope
import io.bridgerdroid.app.proto.Ping
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import java.io.ByteArrayInputStream

class WireFrameTest {
    @Test
    fun roundTripPingFrameMatchesProtocol() {
        val env = Envelope.newBuilder()
            .setSeq(42L)
            .setAck(41L)
            .setTimestampMs(1700000000L)
            .setPing(Ping.newBuilder().setNonce(999L).setClientTsNs(123456789L))
            .build()

        val bytes = WireFrame.encodeFrame(WireFrame.CHANNEL_CONTROL, 0, env)
        assertArrayEquals(byteArrayOf(0x42, 0x44), bytes.copyOfRange(0, 2))
        assertEquals(1, bytes[2].toInt())
        assertEquals(WireFrame.CHANNEL_CONTROL, bytes[3].toInt())

        val decoded = WireFrame.readFrame(ByteArrayInputStream(bytes))
        assertEquals(42L, decoded.envelope.seq)
        assertEquals(999L, decoded.envelope.ping.nonce)
    }

    @Test
    fun parsesPairingUri() {
        val uri = "bridgerdroid://pair?data=%7B%22v%22%3A1%2C%22device_id%22%3A%22pc-1%22%2C%22name%22%3A%22Win11%22%2C%22ips%22%3A%5B%22192.168.1.42%22%5D%2C%22port%22%3A53317%2C%22fp%22%3A%22abcd%22%2C%22secret%22%3A%22123456%22%7D"
        val parsed = SessionClient.parsePairingUri(uri)
        assertNotNull(parsed)
        assertEquals("pc-1", parsed!!.deviceId)
        assertEquals("Win11", parsed.name)
        assertEquals(listOf("192.168.1.42"), parsed.ips)
        assertEquals(53317, parsed.port)
        assertEquals("123456", parsed.secret)
    }
}
