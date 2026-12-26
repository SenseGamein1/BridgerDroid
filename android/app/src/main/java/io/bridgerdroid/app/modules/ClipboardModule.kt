package io.bridgerdroid.app.modules

import android.Manifest
import android.app.AppOpsManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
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
import com.google.protobuf.ByteString
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.core.IdentityManager
import io.bridgerdroid.app.core.OfflineQueue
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
import java.io.BufferedReader
import java.io.InputStreamReader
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
    val notifListenerEnabled: Boolean,
    val accessibilityEnabled: Boolean,
    val shizukuInstalled: Boolean,
    val activeEngine: String
)

/**
 * 3-Tier Zero-Button Android -> PC Auto-Clipboard Engine:
 * 1. ADB READ_LOGS + SYSTEM_ALERT_WINDOW instant kernel-blocking logcat hook (0% idle CPU, zero extra app)
 * 2. Opt-in Accessibility copy/toast listener (zero ADB needed)
 * 3. Direct foreground focus + Quick Settings tile + Share Sheet (+ offline queue)
 */
class ClipboardModule(
    private val context: Context,
    private val identity: IdentityManager,
    private val session: SessionClient
) {
    private val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    private val _history = MutableStateFlow<List<AndroidClipItem>>(emptyList())
    val history: StateFlow<List<AndroidClipItem>> = _history.asStateFlow()

    private val _engineLabel = MutableStateFlow("Checking...")
    val engineLabel: StateFlow<String> = _engineLabel.asStateFlow()

    @Volatile private var suppressHash: String? = null
    @Volatile private var suppressUntilMs: Long = 0L
    @Volatile private var lastLocalHash: String = ""
    @Volatile private var lastLocalWriteMs: Long = 0L
    @Volatile private var lastOverlayAttemptMs: Long = 0L
    private var inboundJob: Job? = null
    private var expiryJob: Job? = null
    private var logWatcherJob: Job? = null
    private var logProc: java.lang.Process? = null
    private var activeScope: CoroutineScope? = null

    private val clipListener = ClipboardManager.OnPrimaryClipChangedListener {
        val scope = activeScope ?: return@OnPrimaryClipChangedListener
        // Suppress echo triggered immediately after we wrote PC clipboard to Android
        if (System.currentTimeMillis() - lastLocalWriteMs < 900L) return@OnPrimaryClipChangedListener
        if (!pushCurrentClipboard(scope, silentIfEmpty = true)) {
            readClipboardViaOverlayFocus(scope)
        }
    }

    fun start(scope: CoroutineScope) {
        if (inboundJob != null) return
        activeScope = scope
        runCatching { clipboard.addPrimaryClipChangedListener(clipListener) }
        BridgerClipboardAccessibilityService.onCopyHint = {
            if (System.currentTimeMillis() - lastLocalWriteMs >= 900L) {
                if (!pushCurrentClipboard(scope, silentIfEmpty = true)) {
                    readClipboardViaOverlayFocus(scope)
                }
            }
        }
        inboundJob = scope.launch(Dispatchers.Main.immediate) {
            session.inbound.collectLatest { env ->
                if (env.hasClipboardSync()) {
                    handleRemoteClipboard(env.clipboardSync)
                }
            }
        }
        expiryJob = scope.launch(Dispatchers.Main.immediate) {
            while (isActive) {
                delay(5000L)
                purgeExpiredSensitiveItems()
            }
        }
        refreshEngineAndWatchers(scope)
        DiagnosticsLog.info("Clipboard", "ClipboardModule active (${_engineLabel.value})")
    }

    fun refreshEngineAndWatchers(scope: CoroutineScope? = activeScope) {
        val st = boosterStatus()
        _engineLabel.value = st.activeEngine
        val s = scope ?: return
        if (st.readLogsGranted && st.overlayAllowed && logWatcherJob == null) {
            startLogcatClipboardWatcher(s)
        } else if ((!st.readLogsGranted || !st.overlayAllowed) && logWatcherJob != null) {
            stopLogcatWatcher()
        }
    }

    private fun startLogcatClipboardWatcher(scope: CoroutineScope) {
        logWatcherJob?.cancel()
        logWatcherJob = scope.launch(Dispatchers.IO) {
            while (isActive) {
                val proc = runCatching {
                    // Kernel-blocks at 0% idle CPU until a real ClipboardService/OneUI clipboard event prints
                    ProcessBuilder(
                        "logcat", "-v", "brief", "-T", "1",
                        "ClipboardService:E",
                        "ClipboardDataHandler:I",
                        "SemClipboardToastController:V",
                        "*:S"
                    ).redirectErrorStream(true).start()
                }.getOrNull() ?: break
                logProc = proc
                try {
                    BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
                        while (isActive) {
                            val line = reader.readLine() ?: break
                            val now = System.currentTimeMillis()
                            // Ignore events caused by our own setPrimaryClip write
                            if (now - lastLocalWriteMs < 1100L) continue
                            if (now - lastOverlayAttemptMs < 600L) continue
                            val isCopyTrigger =
                                line.contains("Denying clipboard access to ${context.packageName}") ||
                                    line.contains("SemClipboardToastController") ||
                                    line.contains("loadClipItemConsumers") ||
                                    line.contains("handleClipboardChanged")
                            if (isCopyTrigger) {
                                lastOverlayAttemptMs = now
                                readClipboardViaOverlayFocus(scope)
                            }
                        }
                    }
                } catch (_: Exception) {
                } finally {
                    runCatching { proc.destroy() }
                    logProc = null
                }
                delay(2000L)
            }
        }
        DiagnosticsLog.info("Clipboard", "Zero-button READ_LOGS clipboard hook started (0% idle CPU)")
    }

    private fun stopLogcatWatcher() {
        logWatcherJob?.cancel()
        logWatcherJob = null
        runCatching { logProc?.destroy() }
        logProc = null
    }

    private fun readClipboardViaOverlayFocus(scope: CoroutineScope) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        if (!Settings.canDrawOverlays(context)) return
        val handler = Handler(Looper.getMainLooper())
        handler.post {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: return@post
            val view = View(context)
            // Focusable 1x1 invisible overlay lets Android 10-15 grant brief clipboard window focus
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
            }, 60L)
        }
    }

    fun stop() {
        BridgerClipboardAccessibilityService.onCopyHint = null
        runCatching { clipboard.removePrimaryClipChangedListener(clipListener) }
        stopLogcatWatcher()
        inboundJob?.cancel()
        inboundJob = null
        expiryJob?.cancel()
        expiryJob = null
        activeScope = null
        DiagnosticsLog.info("Clipboard", "ClipboardModule stopped")
    }

    fun pushCurrentClipboard(scope: CoroutineScope, silentIfEmpty: Boolean = false): Boolean {
        val clip = runCatching { clipboard.primaryClip }.getOrNull()
        val item = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)
        // 1) Try text first
        val text = item?.coerceToText(context)?.toString()?.trim().orEmpty()
        if (text.isNotEmpty()) {
            return pushText(scope, text, sensitive = false)
        }
        // 2) Try image URI on clipboard (e.g., Copy Image in Chrome/Gallery)
        val uri = item?.uri
        if (uri != null) {
            val mime = runCatching { context.contentResolver.getType(uri) }.getOrNull().orEmpty()
            if (mime.startsWith("image/")) {
                val bytes = runCatching {
                    context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                }.getOrNull()
                if (bytes != null && bytes.isNotEmpty() && bytes.size <= 6 * 1024 * 1024) {
                    return pushImagePng(scope, bytes, "Copied Image")
                }
            }
        }
        if (!silentIfEmpty) {
            DiagnosticsLog.warn("Clipboard", "Clipboard empty or blocked — run ADB Booster or enable Auto-Clipboard Accessibility")
        }
        return false
    }

    fun pushImagePng(scope: CoroutineScope, bytes: ByteArray, label: String = "Image"): Boolean {
        if (bytes.isEmpty()) return false
        val hash = sha256Hex(bytes)
        val now = System.currentTimeMillis()
        if (suppressHash == hash && now < suppressUntilMs) return false
        if (lastLocalHash == hash && now - suppressUntilMs < 1000L) return false
        lastLocalHash = hash
        recordItem("[$label (${bytes.size / 1024} KB)]", "phone", hash, false, 0)
        if (!session.state.value.connected) return false
        return session.sendEnvelope(scope) {
            setClipboardSync(
                ClipboardSync.newBuilder()
                    .setItemId(UUID.randomUUID().toString())
                    .setKind(ClipboardKind.CLIP_IMAGE_PNG)
                    .setText(label)
                    .setBinaryData(ByteString.copyFrom(bytes))
                    .setContentHash(hash)
                    .setSourceDeviceId(identity.deviceId)
                    .setIsSensitive(false)
            )
        }
    }

    fun pushText(scope: CoroutineScope, text: String, sensitive: Boolean = false): Boolean {
        if (text.isBlank()) return false
        val safeText = if (text.length > 100_000) text.substring(0, 100_000) else text
        val hash = sha256Hex(safeText.toByteArray(Charsets.UTF_8))
        val now = System.currentTimeMillis()
        if (suppressHash == hash && now < suppressUntilMs) return false
        if (lastLocalHash == hash && now - lastLocalWriteMs < 1500L) return false
        lastLocalHash = hash

        val expirySec = if (sensitive) 60 else 0
        recordItem(safeText, "phone", hash, sensitive, expirySec)
        if (!session.state.value.connected) {
            OfflineQueue.enqueue(context, if (safeText.startsWith("http")) "url" else "text", safeText)
            return false
        }
        val sent = session.sendEnvelope(
            scope,
            flags = if (sensitive) WireFrame.FLAG_SENSITIVE else 0
        ) {
            setClipboardSync(
                ClipboardSync.newBuilder()
                    .setItemId(UUID.randomUUID().toString())
                    .setKind(ClipboardKind.CLIP_TEXT)
                    .setText(safeText)
                    .setContentHash(hash)
                    .setSourceDeviceId(identity.deviceId)
                    .setIsSensitive(sensitive)
                    .setAutoExpireSec(expirySec)
            )
        }
        if (sent) {
            DiagnosticsLog.info("Clipboard", "Auto-synced phone clipboard (${safeText.length} chars) -> PC")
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
        suppressUntilMs = System.currentTimeMillis() + 2000L
        lastLocalHash = item.hash
        lastLocalWriteMs = System.currentTimeMillis()
        runCatching {
            clipboard.setPrimaryClip(ClipData.newPlainText("BridgerDroid", item.text))
        }
    }

    fun togglePin(id: String) {
        _history.value = _history.value.map {
            if (it.id == id) it.copy(pinned = !it.pinned) else it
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
        val a11y = BridgerClipboardAccessibilityService.isEnabled(context)
        val shizukuInstalled = runCatching {
            context.packageManager.getPackageInfo("moe.shizuku.privileged.api", 0)
            true
        }.getOrDefault(false)

        val engine = when {
            readLogs && overlay -> "Auto (ADB Logcat Hook)"
            a11y && overlay -> "Auto (Accessibility Hook)"
            a11y -> "Semi-Auto (Enable Overlay)"
            overlay -> "Tile / Share (Run ADB Booster)"
            else -> "Manual (Run ADB Booster)"
        }

        return ClipboardBoosterStatus(
            readLogsGranted = readLogs,
            overlayAllowed = overlay,
            readClipboardAppOp = mode == AppOpsManager.MODE_ALLOWED,
            notifListenerEnabled = BridgeNotificationListener.isEnabled(context),
            accessibilityEnabled = a11y,
            shizukuInstalled = shizukuInstalled,
            activeEngine = engine
        )
    }

    fun openAccessibilitySettingsIntent(): Intent =
        Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    private fun handleRemoteClipboard(sync: ClipboardSync) {
        if (sync.sourceDeviceId == identity.deviceId) return
        if (sync.kind != ClipboardKind.CLIP_TEXT && sync.kind != ClipboardKind.CLIP_HTML) {
            if (sync.kind == ClipboardKind.CLIP_IMAGE_PNG || sync.kind == ClipboardKind.CLIP_IMAGE_WEBP) {
                recordItem("[Image received from PC (${sync.binaryData.size() / 1024} KB)]", "pc", sync.contentHash, false, 0)
            }
            return
        }
        val text = sync.text
        if (text.isEmpty()) return
        val hash = sync.contentHash.ifBlank { sha256Hex(text.toByteArray(Charsets.UTF_8)) }
        if (lastLocalHash == hash && System.currentTimeMillis() - lastLocalWriteMs < 2000L) return
        suppressHash = hash
        suppressUntilMs = System.currentTimeMillis() + 2200L
        lastLocalHash = hash
        lastLocalWriteMs = System.currentTimeMillis()

        val clipboardWrite = runCatching {
            clipboard.setPrimaryClip(ClipData.newPlainText("BridgerDroid", text))
        }
        if (clipboardWrite.isFailure) return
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
