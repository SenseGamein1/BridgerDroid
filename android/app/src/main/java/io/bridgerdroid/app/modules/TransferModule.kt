package io.bridgerdroid.app.modules

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.OpenableColumns
import androidx.core.app.NotificationCompat
import com.google.protobuf.ByteString
import io.bridgerdroid.app.R
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.FileBrowseRequest
import io.bridgerdroid.app.proto.FileBrowseResponse
import io.bridgerdroid.app.proto.FileEntry
import io.bridgerdroid.app.proto.TransferAccept
import io.bridgerdroid.app.proto.TransferAck
import io.bridgerdroid.app.proto.TransferChunk
import io.bridgerdroid.app.proto.TransferComplete
import io.bridgerdroid.app.proto.TransferOffer
import io.bridgerdroid.app.ui.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

data class TransferProgressUi(
    val id: String,
    val filename: String,
    val direction: String, // "send" | "receive"
    val totalBytes: Long,
    val transferredBytes: Long,
    val state: String, // "sending" | "receiving" | "completed" | "failed"
    val detail: String = ""
)

private data class IncomingMeta(
    val finalFile: File,
    val partFile: File,
    val totalBytes: Long,
    val expectedSha256: String
)

private data class StagedOutgoing(
    val stagedFile: File,
    val filename: String,
    val totalBytes: Long,
    val sha256Hex: String
)

class TransferModule(
    private val context: Context,
    private val session: SessionClient
) {
    // 16 KB chunks match a single TLS 1.3 record so Lane 0 control & Lane 1 media preempt bulk transfers cleanly
    private val chunkSize = 16 * 1024
    private val incomingFiles = ConcurrentHashMap<String, IncomingMeta>()
    private val outgoingStaged = ConcurrentHashMap<String, StagedOutgoing>()
    private var inboundJob: Job? = null

    private val _transfers = MutableStateFlow<List<TransferProgressUi>>(emptyList())
    val transfers: StateFlow<List<TransferProgressUi>> = _transfers.asStateFlow()

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return
        ensureTransferChannel()
        // CRITICAL: use .collect (NEVER .collectLatest) so rapid chunks are never cancelled mid-write!
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collect { env ->
                when {
                    env.hasTransferOffer() -> handleOffer(scope, env.transferOffer)
                    env.hasTransferAccept() -> handleAccept(scope, env.transferAccept)
                    env.hasTransferChunk() -> handleChunk(scope, env.transferChunk)
                    env.hasTransferAck() -> handleAck(env.transferAck)
                    env.hasTransferComplete() -> handleComplete(env.transferComplete)
                    env.hasFileBrowseReq() -> handleBrowse(scope, env.fileBrowseReq)
                }
            }
        }
    }

    fun stop() {
        inboundJob?.cancel()
        inboundJob = null
    }

    /**
     * Stages the shared content:// URI into a private temp file IMMEDIATELY while temporary
     * Share Sheet URI read grants are alive, computes exact real byte count + SHA-256,
     * and offers the file to PC. Prevents 0-byte / SecurityException / truncated transfers!
     */
    fun sendContentUri(
        scope: CoroutineScope,
        uri: Uri,
        isDragStage: Boolean = false,
        mediaId: String = ""
    ): String? {
        var name = "shared_file"
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    name = c.getString(0)?.takeIf { it.isNotBlank() } ?: name
                }
            }
        }
        val mime = context.contentResolver.getType(uri).orEmpty().ifBlank { "application/octet-stream" }
        if (!name.contains('.') && mime.contains('/')) {
            val ext = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
            if (!ext.isNullOrBlank()) name = "$name.$ext"
        }
        val safeName = name.replace(Regex("[/\\\\:*?\"<>|]"), "_").ifBlank { "shared_file.bin" }
        val tid = UUID.randomUUID().toString()

        val stageDir = File(context.cacheDir, "bd_send_stage").apply { mkdirs() }
        val stagedFile = File(stageDir, "${tid.take(8)}_$safeName")
        val md = MessageDigest.getInstance("SHA-256")
        var exactSize = 0L

        val stagedOk = runCatching {
            val input = context.contentResolver.openInputStream(uri)
                ?: throw IllegalStateException("Could not open shared file stream")
            input.use { ins ->
                FileOutputStream(stagedFile).use { outs ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = ins.read(buf)
                        if (n <= 0) break
                        outs.write(buf, 0, n)
                        md.update(buf, 0, n)
                        exactSize += n
                    }
                    outs.flush()
                }
            }
            true
        }.onFailure { err ->
            runCatching { stagedFile.delete() }
            DiagnosticsLog.warn("Transfer", "Failed to read shared URI ($safeName): ${err.message}")
        }.getOrDefault(false)

        if (!stagedOk) return null

        val sha = md.digest().joinToString("") { "%02x".format(it) }
        outgoingStaged[tid] = StagedOutgoing(stagedFile, safeName, exactSize, sha)
        if (!isDragStage) {
            upsertUi(
                TransferProgressUi(
                    id = tid,
                    filename = safeName,
                    direction = "send",
                    totalBytes = exactSize,
                    transferredBytes = 0L,
                    state = "sending",
                    detail = "Sending to PC → Downloads\\BridgerDroid"
                )
            )
        }

        val offered = session.sendEnvelope(scope) {
            setTransferOffer(
                TransferOffer.newBuilder()
                    .setTransferId(tid)
                    .setFilename(safeName)
                    .setMimeType(mime)
                    .setTotalBytes(exactSize)
                    .setSha256Hex(sha)
                    .setIsDragStage(isDragStage)
                    .setMediaId(mediaId)
            )
        }
        if (!offered) {
            outgoingStaged.remove(tid)
            runCatching { stagedFile.delete() }
            if (!isDragStage) {
                upsertUi(
                    TransferProgressUi(
                        id = tid,
                        filename = safeName,
                        direction = "send",
                        totalBytes = exactSize,
                        transferredBytes = 0L,
                        state = "failed",
                        detail = "Not connected to PC"
                    )
                )
            }
            return null
        }
        DiagnosticsLog.info("Transfer", "Offered uncompressed original $safeName ($exactSize bytes, $mime) -> PC")
        return tid
    }

    private fun handleOffer(scope: CoroutineScope, offer: TransferOffer) {
        val dir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            "BridgerDroid"
        ).apply { mkdirs() }
        val safeName = offer.filename.replace(Regex("[/\\\\:*?\"<>|]"), "_").ifBlank { "file.bin" }
        val target = uniqueFile(dir, safeName)
        val part = File(dir, "${target.name}.bdpart").apply { if (exists()) delete() }
        incomingFiles[offer.transferId] = IncomingMeta(
            finalFile = target,
            partFile = part,
            totalBytes = offer.totalBytes,
            expectedSha256 = offer.sha256Hex
        )
        upsertUi(
            TransferProgressUi(
                id = offer.transferId,
                filename = target.name,
                direction = "receive",
                totalBytes = offer.totalBytes,
                transferredBytes = 0L,
                state = "receiving",
                detail = "Receiving from PC…"
            )
        )
        session.sendEnvelope(scope) {
            setTransferAccept(
                TransferAccept.newBuilder()
                    .setTransferId(offer.transferId)
                    .setAccepted(true)
                    .setResumeOffset(0L)
            )
        }
        DiagnosticsLog.info("Transfer", "Receiving ${target.name} (${offer.totalBytes} B) -> Downloads/BridgerDroid")
    }

    private fun handleAccept(scope: CoroutineScope, acc: TransferAccept) {
        val staged = outgoingStaged.remove(acc.transferId) ?: return
        if (!acc.accepted) {
            runCatching { staged.stagedFile.delete() }
            upsertUi(
                TransferProgressUi(
                    id = acc.transferId,
                    filename = staged.filename,
                    direction = "send",
                    totalBytes = staged.totalBytes,
                    transferredBytes = 0L,
                    state = "failed",
                    detail = acc.reason.ifBlank { "Rejected by PC" }
                )
            )
            return
        }
        scope.launch(Dispatchers.IO) {
            try {
                FileInputStream(staged.stagedFile).use { input ->
                    if (acc.resumeOffset > 0) input.skip(acc.resumeOffset)
                    var offset = acc.resumeOffset
                    val buf = ByteArray(chunkSize)
                    var lastUiMs = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        val ok = session.sendEnvelopeBlocking {
                            setTransferChunk(
                                TransferChunk.newBuilder()
                                    .setTransferId(acc.transferId)
                                    .setOffset(offset)
                                    .setData(ByteString.copyFrom(buf, 0, n))
                            )
                        }
                        if (!ok) throw IllegalStateException("Connection dropped during transfer")
                        offset += n
                        val now = System.currentTimeMillis()
                        if (now - lastUiMs >= 120L || offset >= staged.totalBytes) {
                            lastUiMs = now
                            updateProgress(acc.transferId, offset)
                        }
                    }
                    // CRITICAL: send TransferComplete via sendEnvelopeBlocking on CHANNEL_BULK
                    // strictly AFTER the very last TransferChunk so it NEVER overtakes data chunks!
                    session.sendEnvelopeBlocking {
                        setTransferComplete(
                            TransferComplete.newBuilder()
                                .setTransferId(acc.transferId)
                                .setOk(offset >= staged.totalBytes)
                                .setSha256Hex(staged.sha256Hex)
                        )
                    }
                    markState(
                        acc.transferId,
                        if (offset >= staged.totalBytes) "completed" else "failed",
                        if (offset >= staged.totalBytes) "Saved on PC → Downloads\\BridgerDroid" else "Interrupted"
                    )
                    DiagnosticsLog.info("Transfer", "Sent ${staged.filename} ($offset/${staged.totalBytes} B) -> PC")
                }
            } catch (err: Throwable) {
                DiagnosticsLog.warn("Transfer", "Send stream error: ${err.message}")
                session.sendEnvelopeBlocking {
                    setTransferComplete(
                        TransferComplete.newBuilder()
                            .setTransferId(acc.transferId)
                            .setOk(false)
                            .setError(err.message.orEmpty())
                    )
                }
                markState(acc.transferId, "failed", err.message ?: "Send failed")
            } finally {
                runCatching { staged.stagedFile.delete() }
            }
        }
    }

    private fun handleChunk(scope: CoroutineScope, chunk: TransferChunk) {
        val meta = incomingFiles[chunk.transferId] ?: return
        val bytes = chunk.data.toByteArray()
        runCatching {
            RandomAccessFile(meta.partFile, "rw").use { raf ->
                raf.seek(chunk.offset)
                raf.write(bytes)
            }
            val pos = chunk.offset + bytes.size
            updateProgress(chunk.transferId, pos)
            session.sendEnvelope(scope) {
                setTransferAck(
                    TransferAck.newBuilder()
                        .setTransferId(chunk.transferId)
                        .setReceivedBytes(pos)
                )
            }
        }.onFailure { err ->
            DiagnosticsLog.warn("Transfer", "Chunk write failed: ${err.message}")
        }
    }

    private fun handleAck(ack: TransferAck) {
        updateProgress(ack.transferId, ack.receivedBytes)
    }

    private fun handleComplete(done: TransferComplete) {
        val meta = incomingFiles.remove(done.transferId) ?: return
        if (!done.ok) {
            runCatching { meta.partFile.delete() }
            markState(done.transferId, "failed", done.error.ifBlank { "Transfer failed" })
            DiagnosticsLog.warn("Transfer", "Transfer failed: ${done.error}")
            return
        }
        val actualSize = meta.partFile.length()
        val sizeOk = meta.totalBytes == 0L || actualSize == meta.totalBytes
        val expectedSha = done.sha256Hex.ifBlank { meta.expectedSha256 }
        val actualSha = if (meta.partFile.exists()) sha256File(meta.partFile).orEmpty() else ""
        val shaOk = expectedSha.isBlank() || actualSha.equals(expectedSha, ignoreCase = true)

        if (!sizeOk || !shaOk) {
            runCatching { meta.partFile.delete() }
            val reason = if (!sizeOk) "Incomplete ($actualSize/${meta.totalBytes} B)" else "Checksum mismatch"
            markState(done.transferId, "failed", reason)
            DiagnosticsLog.warn("Transfer", "Rejected corrupt file ${meta.finalFile.name}: $reason")
            return
        }

        if (meta.partFile.exists()) {
            val renamed = meta.partFile.renameTo(meta.finalFile)
            if (!renamed) {
                runCatching { meta.partFile.delete() }
                markState(done.transferId, "failed", "Could not move file into Downloads/BridgerDroid")
                DiagnosticsLog.warn("Transfer", "renameTo failed for ${meta.finalFile.name}")
                return
            }
        } else if (meta.totalBytes == 0L) {
            meta.finalFile.createNewFile()
        }
        runCatching {
            MediaScannerConnection.scanFile(context, arrayOf(meta.finalFile.absolutePath), null, null)
        }
        markState(done.transferId, "completed", "Saved to Downloads/BridgerDroid")
        postFileSavedNotification(meta.finalFile.name, actualSize)
        DiagnosticsLog.info("Transfer", "Verified & saved ${meta.finalFile.name} ($actualSize bytes)")
    }

    private fun handleBrowse(scope: CoroutineScope, req: FileBrowseRequest) {
        val root = Environment.getExternalStorageDirectory()
        val builder = FileBrowseResponse.newBuilder()
        runCatching {
            val rootCanon = root.canonicalFile
            val requested = if (req.path.isBlank()) rootCanon else File(req.path).canonicalFile
            val insideRoot = requested == rootCanon || requested.path.startsWith(rootCanon.path + File.separator)
            if (!insideRoot) {
                builder.path = rootCanon.absolutePath
                builder.error = "Access denied: path outside shared storage"
                return@runCatching
            }
            builder.path = requested.absolutePath
            requested.listFiles()?.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() }))
                ?.take(150)
                ?.forEach { f ->
                    builder.addEntries(
                        FileEntry.newBuilder()
                            .setName(f.name)
                            .setPath(f.absolutePath)
                            .setIsDir(f.isDirectory)
                            .setSizeBytes(if (f.isFile) f.length() else 0L)
                            .setModifiedSec(f.lastModified() / 1000L)
                    )
                }
        }.onFailure { err ->
            builder.error = err.message.orEmpty()
        }
        session.sendEnvelope(scope) { setFileBrowseRes(builder) }
    }

    private fun upsertUi(item: TransferProgressUi) {
        val list = _transfers.value.filterNot { it.id == item.id }
        _transfers.value = (listOf(item) + list).take(12)
    }

    private fun updateProgress(id: String, bytes: Long) {
        _transfers.value = _transfers.value.map {
            if (it.id == id) it.copy(transferredBytes = maxOf(it.transferredBytes, bytes)) else it
        }
    }

    private fun markState(id: String, state: String, detail: String) {
        _transfers.value = _transfers.value.map {
            if (it.id == id) it.copy(
                state = state,
                detail = detail,
                transferredBytes = if (state == "completed") it.totalBytes else it.transferredBytes
            ) else it
        }
    }

    private fun uniqueFile(dir: File, name: String): File {
        val candidate = File(dir, name)
        if (!candidate.exists()) return candidate
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0) name.substring(0, dot) else name
        val ext = if (dot > 0) name.substring(dot) else ""
        for (i in 1..999) {
            val alt = File(dir, "$stem ($i)$ext")
            if (!alt.exists()) return alt
        }
        return File(dir, "${stem}_${System.currentTimeMillis()}$ext")
    }

    private fun sha256File(file: File): String? = runCatching {
        val md = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        md.digest().joinToString("") { "%02x".format(it) }
    }.getOrNull()

    private fun ensureTransferChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val mgr = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            mgr.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_TRANSFERS,
                    "File Transfers",
                    NotificationManager.IMPORTANCE_DEFAULT
                ).apply {
                    description = "Alerts when files arrive from your PC"
                }
            )
        }
    }

    private fun postFileSavedNotification(filename: String, sizeBytes: Long) {
        val mgr = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val openIntent = PendingIntent.getActivity(
            context,
            302,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val sizeText = if (sizeBytes >= 1024 * 1024) {
            String.format("%.1f MB", sizeBytes / (1024.0 * 1024.0))
        } else {
            "${maxOf(1L, sizeBytes / 1024L)} KB"
        }
        val notif = NotificationCompat.Builder(context, CHANNEL_TRANSFERS)
            .setSmallIcon(R.drawable.ic_stat_bridge)
            .setContentTitle("File Received · $filename")
            .setContentText("$sizeText saved to Downloads/BridgerDroid")
            .setAutoCancel(true)
            .setContentIntent(openIntent)
            .build()
        runCatching { mgr.notify((System.currentTimeMillis() % 50000).toInt() + 2000, notif) }
    }

    companion object {
        private const val CHANNEL_TRANSFERS = "bridgerdroid_transfers"
    }
}
