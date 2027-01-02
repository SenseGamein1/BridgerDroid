package io.bridgerdroid.app.core

import io.bridgerdroid.app.proto.Envelope
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

object WireFrame {
    const val PROTOCOL_VERSION: Int = 1
    const val MIN_SUPPORTED_VERSION: Int = 1
    val MAGIC: ByteArray = byteArrayOf(0x42, 0x44) // "BD"
    const val FRAME_VERSION: Byte = 1
    const val MAX_FRAME_LEN: Int = 16 * 1024 * 1024

    const val CHANNEL_CONTROL: Int = 0
    const val CHANNEL_BULK: Int = 1
    const val CHANNEL_REALTIME: Int = 2

    const val FLAG_SENSITIVE: Int = 0b0000_1000

    object Caps {
        const val CLIPBOARD_TEXT: Long = 1L shl 0
        const val CLIPBOARD_IMAGE: Long = 1L shl 1
        const val OTP_BRIDGE: Long = 1L shl 2
        const val GALLERY_MEDIASTORE: Long = 1L shl 3
        const val FILE_TRANSFER: Long = 1L shl 4
        const val NOTIFICATIONS: Long = 1L shl 5
        const val CALLS_SMS: Long = 1L shl 6
        const val DOCK_CONTROLS: Long = 1L shl 7
        const val AUDIO_MIXER: Long = 1L shl 8
        const val INPUT_TO_PC: Long = 1L shl 9
        const val INPUT_TO_PHONE: Long = 1L shl 10
        const val VIRTUAL_CAM: Long = 1L shl 11
        const val VIRTUAL_MIC: Long = 1L shl 12
        const val PC_AUDIO_TO_PHONE: Long = 1L shl 13
        const val SCREEN_MIRROR: Long = 1L shl 14
        const val MIRROR_AUDIO: Long = 1L shl 15
        const val POWER_COMMANDS: Long = 1L shl 16
        const val MEDIA_SMTC: Long = 1L shl 17
        const val FIND_DEVICE: Long = 1L shl 18
        const val STORAGE_BROWSE: Long = 1L shl 19

        fun androidPhase1(): Long {
            val base = CLIPBOARD_TEXT or CLIPBOARD_IMAGE or
                GALLERY_MEDIASTORE or FILE_TRANSFER or
                DOCK_CONTROLS or AUDIO_MIXER or INPUT_TO_PC or
                INPUT_TO_PHONE or VIRTUAL_CAM or VIRTUAL_MIC or PC_AUDIO_TO_PHONE or
                SCREEN_MIRROR or MIRROR_AUDIO or POWER_COMMANDS or MEDIA_SMTC or
                FIND_DEVICE or STORAGE_BROWSE
            return if (io.bridgerdroid.app.BuildConfig.IS_FULL_EDITION) {
                base or OTP_BRIDGE or NOTIFICATIONS or CALLS_SMS
            } else {
                base
            }
        }
    }

    data class DecodedFrame(
        val channel: Int,
        val flags: Int,
        val envelope: Envelope
    )

    fun encodeFrame(channel: Int, flags: Int, envelope: Envelope): ByteArray {
        val body = envelope.toByteArray()
        val buf = ByteBuffer.allocate(8 + body.size).order(ByteOrder.BIG_ENDIAN)
        buf.put(MAGIC)
        buf.put(FRAME_VERSION)
        buf.put(((channel and 0x03) or (flags and 0xFC)).toByte())
        buf.putInt(body.size)
        buf.put(body)
        return buf.array()
    }

    @Throws(IOException::class)
    fun writeFrame(out: OutputStream, channel: Int, flags: Int, envelope: Envelope) {
        val bytes = encodeFrame(channel, flags, envelope)
        out.write(bytes)
        out.flush()
    }

    @Throws(IOException::class)
    fun readFrame(input: InputStream): DecodedFrame {
        val dis = DataInputStream(input)
        val header = ByteArray(8)
        dis.readFully(header)

        if (header[0] != MAGIC[0] || header[1] != MAGIC[1]) {
            throw IOException("Invalid frame magic: ${header[0]}, ${header[1]}")
        }
        if (header[2] != FRAME_VERSION) {
            throw IOException("Unsupported frame version: ${header[2]}")
        }
        val chanFlags = header[3].toInt() and 0xFF
        val channel = chanFlags and 0x03
        val flags = chanFlags and 0xFC
        val len = ByteBuffer.wrap(header, 4, 4).order(ByteOrder.BIG_ENDIAN).int
        if (len < 0 || len > MAX_FRAME_LEN) {
            throw IOException("Frame length out of bounds: $len")
        }
        val body = ByteArray(len)
        dis.readFully(body)
        val envelope = Envelope.parseFrom(body)
        return DecodedFrame(channel, flags, envelope)
    }
}
