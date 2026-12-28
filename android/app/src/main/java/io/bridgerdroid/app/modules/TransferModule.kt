package io.bridgerdroid.app.modules

import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.OpenableColumns
import com.google.protobuf.ByteString
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.FileBrowseRequest
import io.bridgerdroid.app.proto.FileBrowseResponse
import io.bridgerdroid.app.proto.FileEntry
import io.bridgerdroid.app.proto.TransferAccept
import io.bridgerdroid.app.proto.TransferChunk
import io.bridgerdroid.app.proto.TransferComplete
import io.bridgerdroid.app.proto.TransferOffer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import java.io.File
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class TransferModule(
    private val context: Context,
    private val session: SessionClient
) {
    // 32 KB chunks let QoS Lane 0 control frames preempt bulk transfers in <8 ms over USB/LAN
    private val chunkSize = 32 * 1024
    private val incomingFiles = ConcurrentHashMap<String, File>()
    private val outgoingUris = ConcurrentHashMap<String, Pair<Uri, Long>>()
    private var inboundJob: Job? = null

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return
        inboundJob = scope.launch(Dispatchers.IO) {
            session.inbound.collectLatest { env ->
                when {
                    env.hasTransferOffer() -> handleOffer(scope, env.transferOffer)
                    env.hasTransferAccept() -> handleAccept(scope, env.transferAccept)
                    env.hasTransferChunk() -> handleChunk(env.transferChunk)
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

    fun sendContentUri(
        scope: CoroutineScope,
        uri: Uri,
        isDragStage: Boolean = false,
        mediaId: String = ""
    ): String? {
        var name = "shared_file"
        var size = 0L
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    name = c.getString(0)?.takeIf { it.isNotBlank() } ?: name
                    size = c.getLong(1)
                }
            }
        }
        val mime = context.contentResolver.getType(uri).orEmpty().ifBlank { "application/octet-stream" }
        // Preserve exact original extension — zero recompression or renaming
        if (!name.contains('.') && mime.contains('/')) {
            val ext = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
            if (!ext.isNullOrBlank()) name = "$name.$ext"
        }
        val sha = sha256Uri(uri).orEmpty()
        val tid = UUID.randomUUID().toString()
        outgoingUris[tid] = uri to size
        session.sendEnvelope(scope) {
            setTransferOffer(
                TransferOffer.newBuilder()
                    .setTransferId(tid)
                    .setFilename(name)
                    .setMimeType(mime)
                    .setTotalBytes(size)
                    .setSha256Hex(sha)
                    .setIsDragStage(isDragStage)
                    .setMediaId(mediaId)
            )
        }
        DiagnosticsLog.info("Transfer", "Offered uncompressed original $name ($size bytes, $mime) -> PC")
        return tid
    }

    private fun handleOffer(scope: CoroutineScope, offer: TransferOffer) {
        val dir = File(
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
            "BridgerDroid"
        ).apply { mkdirs() }
        val target = File(dir, offer.filename.replace(Regex("[/\\\\:*?\"<>|]"), "_"))
        incomingFiles[offer.transferId] = target
        session.sendEnvelope(scope) {
            setTransferAccept(
                TransferAccept.newBuilder()
                    .setTransferId(offer.transferId)
                    .setAccepted(true)
                    .setResumeOffset(0L)
            )
        }
        DiagnosticsLog.info("Transfer", "Receiving ${offer.filename} -> Downloads/BridgerDroid")
    }

    private fun handleAccept(scope: CoroutineScope, acc: TransferAccept) {
        if (!acc.accepted) return
        val (uri, total) = outgoingUris.remove(acc.transferId) ?: return
        scope.launch(Dispatchers.IO) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.use { input ->
                    if (acc.resumeOffset > 0) input.skip(acc.resumeOffset)
                    var offset = acc.resumeOffset
                    val buf = ByteArray(chunkSize)
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        // Sequential blocking write preserves exact byte order & prevents coroutine storms on huge 4K/RAW files
                        val ok = session.sendEnvelopeBlocking {
                            setTransferChunk(
                                TransferChunk.newBuilder()
                                    .setTransferId(acc.transferId)
                                    .setOffset(offset)
                                    .setData(ByteString.copyFrom(buf, 0, n))
                            )
                        }
                        if (!ok) break
                        offset += n
                    }
                    session.sendEnvelope(scope) {
                        setTransferComplete(
                            TransferComplete.newBuilder()
                                .setTransferId(acc.transferId)
                                .setOk(offset >= total || total == 0L)
                        )
                    }
                }
            }.onFailure { err ->
                DiagnosticsLog.warn("Transfer", "Send stream error: ${err.message}")
                session.sendEnvelope(scope) {
                    setTransferComplete(
                        TransferComplete.newBuilder()
                            .setTransferId(acc.transferId)
                            .setOk(false)
                            .setError(err.message.orEmpty())
                    )
                }
            }
        }
    }

    private fun handleChunk(chunk: TransferChunk) {
        val file = incomingFiles[chunk.transferId] ?: return
        runCatching {
            RandomAccessFile(file, "rw").use { raf ->
                raf.seek(chunk.offset)
                raf.write(chunk.data.toByteArray())
            }
        }
    }

    private fun handleComplete(done: TransferComplete) {
        val file = incomingFiles.remove(done.transferId) ?: return
        if (done.ok) {
            DiagnosticsLog.info("Transfer", "Saved ${file.name} (${file.length()} bytes)")
        } else {
            DiagnosticsLog.warn("Transfer", "Transfer failed: ${done.error}")
        }
    }

    private fun handleBrowse(scope: CoroutineScope, req: FileBrowseRequest) {
        val root = Environment.getExternalStorageDirectory()
        val target = if (req.path.isBlank()) root else File(req.path)
        val builder = FileBrowseResponse.newBuilder().setPath(target.absolutePath)
        runCatching {
            target.listFiles()?.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() }))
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

    private fun sha256Uri(uri: Uri): String? = runCatching {
        val md = MessageDigest.getInstance("SHA-256")
        context.contentResolver.openInputStream(uri)?.use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        } ?: return null
        md.digest().joinToString("") { "%02x".format(it) }
    }.getOrNull()
}
