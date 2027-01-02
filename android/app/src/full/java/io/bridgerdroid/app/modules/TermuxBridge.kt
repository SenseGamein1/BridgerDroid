package io.bridgerdroid.app.modules

import android.content.Context
import android.content.Intent
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.proto.NotificationEvent
import io.bridgerdroid.app.proto.NotificationOp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.InetAddress
import java.net.ServerSocket
import java.security.SecureRandom

class TermuxBridge(
    private val context: Context,
    private val session: SessionClient,
    private val clipboard: ClipboardModule
) {
    private var inboundJob: Job? = null
    private var httpServer: ServerSocket? = null
    private var httpJob: Job? = null

    val localToken: String by lazy {
        val prefs = context.getSharedPreferences("bridgerdroid_prefs", Context.MODE_PRIVATE)
        prefs.getString("termux_local_token", null) ?: run {
            val bytes = ByteArray(12)
            SecureRandom().nextBytes(bytes)
            val tok = bytes.joinToString("") { "%02x".format(it) }
            prefs.edit().putString("termux_local_token", tok).apply()
            tok
        }
    }

    fun start(scope: CoroutineScope) {
        if (inboundJob == null) {
            inboundJob = scope.launch(Dispatchers.IO) {
                session.inbound.collect { env ->
                    if (env.hasTermuxCmd()) {
                        runTermuxScript(
                            scriptPath = env.termuxCmd.scriptPath,
                            args = env.termuxCmd.arguments,
                            background = env.termuxCmd.background
                        )
                    }
                }
            }
        }
        startLocalEndpoint(scope)
    }

    fun stop() {
        inboundJob?.cancel()
        inboundJob = null
        httpJob?.cancel()
        httpJob = null
        runCatching { httpServer?.close() }
        httpServer = null
    }

    fun runTermuxScript(scriptPath: String, args: String, background: Boolean = true): Boolean {
        return runCatching {
            val intent = Intent("com.termux.RUN_COMMAND").apply {
                setClassName("com.termux", "com.termux.app.RunCommandService")
                putExtra("com.termux.RUN_COMMAND_PATH", scriptPath.ifBlank { "/data/data/com.termux/files/usr/bin/bash" })
                if (args.isNotBlank()) {
                    putExtra("com.termux.RUN_COMMAND_ARGUMENTS", args.split(" ").toTypedArray())
                }
                putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
                putExtra("com.termux.RUN_COMMAND_BACKGROUND", background)
                putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
            }
            context.startService(intent)
            DiagnosticsLog.info("Termux", "Triggered Termux script: $scriptPath")
            true
        }.getOrElse { err ->
            DiagnosticsLog.warn("Termux", "Termux RUN_COMMAND failed (install Termux & grant permission): ${err.message}")
            false
        }
    }

    private fun startLocalEndpoint(scope: CoroutineScope) {
        if (httpServer != null) return
        httpJob = scope.launch(Dispatchers.IO) {
            runCatching {
                val srv = ServerSocket(53319, 8, InetAddress.getByName("127.0.0.1"))
                httpServer = srv
                DiagnosticsLog.info("Termux", "Local CLI hook listening on 127.0.0.1:53319")
                while (!srv.isClosed) {
                    val sock = srv.accept()
                    launch(Dispatchers.IO) {
                        handleHttpClient(scope, sock)
                    }
                }
            }
        }
    }

    private fun handleHttpClient(scope: CoroutineScope, sock: java.net.Socket) {
        sock.use { s ->
            s.soTimeout = 5000
            val reader = BufferedReader(InputStreamReader(s.getInputStream()))
            val reqLine = reader.readLine() ?: return
            val parts = reqLine.split(" ")
            val method = parts.getOrNull(0).orEmpty()
            val path = parts.getOrNull(1) ?: "/"
            var contentLen = 0
            var auth = ""
            var headerCount = 0
            while (headerCount < 64) {
                headerCount++
                val line = reader.readLine() ?: break
                if (line.isBlank()) break
                if (line.startsWith("Content-Length:", ignoreCase = true)) {
                    contentLen = line.substringAfter(":").trim().toIntOrNull() ?: 0
                } else if (line.startsWith("Authorization:", ignoreCase = true)) {
                    auth = line.substringAfter(":").trim()
                }
            }
            val writer = OutputStreamWriter(s.getOutputStream())
            val expectedBytes = "Bearer $localToken".toByteArray(Charsets.UTF_8)
            val providedBytes = auth.toByteArray(Charsets.UTF_8)
            if (localToken.isBlank() || !java.security.MessageDigest.isEqual(expectedBytes, providedBytes)) {
                writer.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 12\r\n\r\nUnauthorized")
                writer.flush()
                return
            }
            if (method != "POST") {
                writer.write("HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 18\r\n\r\nMethod Not Allowed")
                writer.flush()
                return
            }
            val capped = contentLen.coerceIn(0, 65536)
            val bodyBuf = CharArray(capped)
            var totalRead = 0
            while (totalRead < capped) {
                val n = reader.read(bodyBuf, totalRead, capped - totalRead)
                if (n <= 0) break
                totalRead += n
            }
            val body = String(bodyBuf, 0, totalRead)
            when (path) {
                "/notify" -> {
                    val json = runCatching { JSONObject(body) }.getOrNull()
                    val title = json?.optString("title", "Termux") ?: "Termux"
                    val text = json?.optString("text", body) ?: body
                    session.sendEnvelope(scope) {
                        setNotificationEvent(
                            NotificationEvent.newBuilder()
                                .setKey("termux_cli_${System.currentTimeMillis()}")
                                .setPackageName("com.termux")
                                .setAppName("Termux")
                                .setTitle(title)
                                .setText(text)
                                .setPostTimeMs(System.currentTimeMillis())
                                .setOp(NotificationOp.NOTIF_POSTED)
                                .setIsClearable(true)
                        )
                    }
                }
                "/clipboard" -> {
                    clipboard.pushText(scope, body.trim())
                }
                else -> {
                    writer.write("HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\n\r\nNot Found")
                    writer.flush()
                    return
                }
            }
            writer.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK")
            writer.flush()
        }
    }
}
