package io.bridgerdroid.app.modules

import android.Manifest
import android.app.AppOpsManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import androidx.core.content.ContextCompat
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.IdentityManager
import io.bridgerdroid.app.core.SessionClient
import io.bridgerdroid.app.core.WireFrame
import io.bridgerdroid.app.proto.ClipboardKind
import io.bridgerdroid.app.proto.ClipboardSync
import io.bridgerdroid.app.proto.OtpAlert
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.security.MessageDigest
import java.util.UUID

data class AndroidClipItem(
    val id: String,
    val text: String,
    val source: String,
    val hash: String,
    val pinned: Boolean,
    val isSensitive: Boolean,
    val createdMs: Long,
    val expiresMs: Long?
)

data class ClipboardBoosterStatus(
    val readLogsGranted: Boolean,
    val overlayAllowed: Boolean,
    val readClipboardAppOp: Boolean,
    val notifListenerEnabled: Boolean
)

class ClipboardModule(
    private val context: Context,
    private val identity: IdentityManager,
    private val session: SessionClient
) {
    private val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    private val _history = MutableStateFlow<List<AndroidClipItem>>(emptyList())
    val history: StateFlow<List<AndroidClipItem>> = _history.asStateFlow()

    @Volatile private var suppressHash: String? = null
    @Volatile private var suppressUntilMs: Long = 0L
    @Volatile private var lastLocalHash: String = ""
    private var inboundJob: Job? = null
    private var expiryJob: Job? = null
    private var activeScope: CoroutineScope? = null

    private val clipListener = ClipboardManager.OnPrimaryClipChangedListener {
        val scope = activeScope ?: return@OnPrimaryClipChangedListener
        // First try direct read (works in foreground or with READ_LOGS/appops on some ROMs)
        if (!pushCurrentClipboard(scope, silentIfEmpty = true)) {
            // Android 10-13+ background fallback: grab 1px transparent overlay focus briefly
            readClipboardViaOverlayFocus(scope)
        }
    }

    private fun readClipboardViaOverlayFocus(scope: CoroutineScope) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        if (!Settings.canDrawOverlays(context)) return
        val handler = Handler(Looper.getMainLooper())
        handler.post {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return@post
            val view = View(context)
            val params = WindowManager.LayoutParams(
                1,
                1,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                    WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.TOP or Gravity.START
                x = 0
                y = 0
                alpha = 0f
            }
            val added = runCatching {
                wm.addView(view, params)
                true
            }.getOrDefault(false)
            if (!added) return@post
            handler.postDelayed({
                runCatching { pushCurrentClipboard(scope, silentIfEmpty = true) }
                runCatching { wm.removeViewImmediate(view) }
            }, 65L)
        }
    }

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return
        activeScope = scope
        runCatching { clipboard.addPrimaryClipChangedListener(clipListener) }
        inboundJob = scope.launch(Dispatchers.Main.immediate) {
            session.inbound.collectLatest { env ->
                if (env.hasClipboardSync()) {
                    handleRemoteClipboard(env.clipboardSync)
                }
            }
        }
        expiryJob = scope.launch(Dispatchers.Main.immediate) {
            while (isActive) {
                delay(1000L)
                purgeExpiredSensitiveItems()
            }
        }
        DiagnosticsLog.info("Clipboard", "ClipboardModule active")
    }

    fun stop() {
        runCatching { clipboard.removePrimaryClipChangedListener(clipListener) }
        inboundJob?.cancel()
        inboundJob = null
        expiryJob?.cancel()
        expiryJob = null
        activeScope = null
        DiagnosticsLog.info("Clipboard", "ClipboardModule stopped")
    }

    fun pushCurrentClipboard(scope: CoroutineScope, silentIfEmpty: Boolean = false): Boolean {
        val clip = runCatching { clipboard.primaryClip }.getOrNull()
        val text = clip?.takeIf { it.itemCount > 0 }
            ?.getItemAt(0)
            ?.coerceToText(context)
            ?.toString()
            ?.trim()
            .orEmpty()

        if (text.isEmpty()) {
            if (!silentIfEmpty) {
                DiagnosticsLog.warn("Clipboard", "Phone clipboard is empty or unreadable in background (use ADB Booster or Share Sheet)")
            }
            return false
        }
        return pushText(scope, text, sensitive = false)
    }

    fun pushText(scope: CoroutineScope, text: String, sensitive: Boolean = false): Boolean {
        if (text.isBlank()) return false
        val hash = sha256Hex(text.toByteArray(Charsets.UTF_8))
        val now = System.currentTimeMillis()
        if (suppressHash == hash && now < suppressUntilMs) return false
        if (lastLocalHash == hash && now - suppressUntilMs < 800L) return false
        lastLocalHash = hash

        val expirySec = if (sensitive) 60 else 0
        recordItem(text, "phone", hash, sensitive, expirySec)
        val sent = session.sendEnvelope(
            scope,
            flags = if (sensitive) WireFrame.FLAG_SENSITIVE else 0
        ) {
            setClipboardSync(
                ClipboardSync.newBuilder()
                    .setItemId(UUID.randomUUID().toString())
                    .setKind(ClipboardKind.CLIP_TEXT)
                    .setText(text)
                    .setContentHash(hash)
                    .setSourceDeviceId(identity.deviceId)
                    .setIsSensitive(sensitive)
                    .setAutoExpireSec(expirySec)
            )
        }
        if (sent) {
            DiagnosticsLog.info("Clipboard", "Sent clipboard text (${text.length} chars) -> PC")
        }
        return sent
    }

    fun sendOtpAlert(scope: CoroutineScope, otp: OtpParser.ParsedOtp) {
        session.sendEnvelope(scope, flags = WireFrame.FLAG_SENSITIVE) {
            setOtpAlert(
                OtpAlert.newBuilder()
                    .setId(UUID.randomUUID().toString())
                    .setCode(otp.code)
                    .setSender(otp.sender)
                    .setPreview(otp.preview)
                    .setAutoExpireSec(60)
            )
        }
        DiagnosticsLog.info("OTP", "Forwarded OTP ${otp.code} from ${otp.sender} -> PC")
    }

    fun copyToLocal(item: AndroidClipItem) {
        suppressHash = item.hash
        suppressUntilMs = System.currentTimeMillis() + 1800L
        lastLocalHash = item.hash
        runCatching {
            clipboard.setPrimaryClip(ClipData.newPlainText("BridgerDroid", item.text))
        }.onFailure {
            DiagnosticsLog.warn("Clipboard", "Couldn't copy the selected item to Android: ${it.message}")
        }
    }

    fun togglePin(id: String) {
        _history.value = _history.value.map {
            if (it.id == id) it.copy(pinned = !it.pinned)
            else it
        }
    }

    fun deleteItem(id: String) {
        _history.value = _history.value.filterNot { it.id == id }
    }

    fun boosterStatus(): ClipboardBoosterStatus {
        val readLogs = ContextCompat.checkSelfPermission(
            context, Manifest.permission.READ_LOGS
        ) == PackageManager.PERMISSION_GRANTED
        val overlay = Settings.canDrawOverlays(context)
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = runCatching {
            @Suppress("DEPRECATION")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    "android:read_clipboard",
                    Process.myUid(),
                    context.packageName
                )
            } else {
                AppOpsManager.MODE_ALLOWED
            }
        }.getOrDefault(AppOpsManager.MODE_DEFAULT)

        return ClipboardBoosterStatus(
            readLogsGranted = readLogs,
            overlayAllowed = overlay,
            readClipboardAppOp = mode == AppOpsManager.MODE_ALLOWED,
            notifListenerEnabled = BridgeNotificationListener.isEnabled(context)
        )
    }

    private fun handleRemoteClipboard(sync: ClipboardSync) {
        if (sync.sourceDeviceId == identity.deviceId) return
        if (sync.kind != ClipboardKind.CLIP_TEXT && sync.kind != ClipboardKind.CLIP_HTML) {
            if (sync.kind == ClipboardKind.CLIP_IMAGE_PNG || sync.kind == ClipboardKind.CLIP_IMAGE_WEBP) {
                recordItem("[Image received from PC (${sync.binaryData.size() / 1024} KB)]", "pc", sync.contentHash, false, 0)
                DiagnosticsLog.info("Clipboard", "Received image (${sync.binaryData.size() / 1024} KB) from PC")
            }
            return
        }
        val text = sync.text
        if (text.isEmpty()) return
        val hash = sync.contentHash.ifBlank { sha256Hex(text.toByteArray(Charsets.UTF_8)) }
        suppressHash = hash
        suppressUntilMs = System.currentTimeMillis() + 1800L
        lastLocalHash = hash

        val clipboardWrite = runCatching {
            clipboard.setPrimaryClip(ClipData.newPlainText("BridgerDroid", text))
        }
        if (clipboardWrite.isFailure) {
            DiagnosticsLog.warn("Clipboard", "Couldn't copy received text to Android clipboard: ${clipboardWrite.exceptionOrNull()?.message}")
            return
        }
        recordItem(text, "pc", hash, sync.isSensitive, sync.autoExpireSec)
        DiagnosticsLog.info("Clipboard", "Received text (${text.length} chars) from PC -> Phone")
    }

    private fun purgeExpiredSensitiveItems() {
        val now = System.currentTimeMillis()
        val expired = _history.value.filter {
            it.isSensitive && it.expiresMs != null && it.expiresMs <= now
        }
        if (expired.isEmpty()) return

        _history.value = _history.value.filterNot { item -> expired.any { it.id == item.id } }
        val currentText = runCatching {
            clipboard.primaryClip?.takeIf { it.itemCount > 0 }
                ?.getItemAt(0)?.coerceToText(context)?.toString()
        }.getOrNull()
        if (currentText != null) {
            val currentHash = sha256Hex(currentText.toByteArray(Charsets.UTF_8))
            if (expired.any { it.hash == currentHash }) {
                runCatching {
                    clipboard.setPrimaryClip(ClipData.newPlainText("", ""))
                }.onFailure {
                    DiagnosticsLog.warn("Clipboard", "Expired sensitive text couldn't be cleared from Android clipboard: ${it.message}")
                }
            }
        }
        DiagnosticsLog.info("Clipboard", "Removed ${expired.size} expired sensitive item(s) from Android history")
    }

    private fun recordItem(
        text: String,
        source: String,
        hash: String,
        isSensitive: Boolean,
        expirySec: Int
    ) {
        val now = System.currentTimeMillis()
        val expiresMs = if (isSensitive && expirySec > 0) now + expirySec * 1000L else null
        val next = buildList {
            add(
                AndroidClipItem(
                    id = UUID.randomUUID().toString(),
                    text = text,
                    source = source,
                    hash = hash,
                    pinned = false,
                    isSensitive = isSensitive,
                    createdMs = now,
                    expiresMs = expiresMs
                )
            )
            _history.value
                .filter {
                    it.hash != hash && if (it.isSensitive) {
                        it.expiresMs?.let { expiry -> expiry > now } == true
                    } else {
                        it.pinned || it.expiresMs == null || it.expiresMs > now
                    }
                }
                .take(49)
                .forEach { add(it) }
        }
        _history.value = next
    }

    companion object {
        fun sha256Hex(bytes: ByteArray): String =
            MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    }
}
