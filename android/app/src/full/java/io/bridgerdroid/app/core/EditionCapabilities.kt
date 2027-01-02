package io.bridgerdroid.app.core

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.TelephonyManager
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import androidx.core.content.ContextCompat
import io.bridgerdroid.app.modules.BridgeNotificationListener
import io.bridgerdroid.app.modules.BridgerClipboardAccessibilityService
import io.bridgerdroid.app.modules.ClipboardModule
import io.bridgerdroid.app.modules.OtpParser
import io.bridgerdroid.app.modules.TermuxBridge
import io.bridgerdroid.app.proto.CallAction
import io.bridgerdroid.app.proto.CallCommand
import io.bridgerdroid.app.proto.CallEvent
import io.bridgerdroid.app.proto.CallStatus
import io.bridgerdroid.app.proto.NotificationAction
import io.bridgerdroid.app.proto.NotificationEvent
import io.bridgerdroid.app.proto.SmsMessageItem
import io.bridgerdroid.app.proto.SmsSendRequest
import io.bridgerdroid.app.proto.SmsSyncRequest
import io.bridgerdroid.app.proto.SmsThreadList
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.BufferedReader
import java.io.InputStreamReader

object EditionCapabilities {
    @Volatile private var termuxBridge: TermuxBridge? = null
    @Volatile private var logWatcherJob: Job? = null
    @Volatile private var logProc: Process? = null
    @Volatile private var phoneStateReceiver: BroadcastReceiver? = null
    @Volatile private var lastIncomingNumber: String = ""
    @Volatile private var overlayInFlight: Boolean = false

    fun bindNotificationCallbacks(
        onOtp: (OtpParser.ParsedOtp) -> Unit,
        onEvent: (NotificationEvent) -> Boolean
    ) {
        BridgeNotificationListener.onOtpDetected = onOtp
        BridgeNotificationListener.onNotificationEvent = onEvent
    }

    fun clearNotificationCallbacks() {
        BridgeNotificationListener.onOtpDetected = null
        BridgeNotificationListener.onNotificationEvent = null
    }

    fun isNotificationListenerEnabled(context: Context): Boolean =
        BridgeNotificationListener.isEnabled(context)

    fun openNotificationListenerSettingsIntent(): Intent? =
        BridgeNotificationListener.openSettingsIntent()

    fun requestNotificationListenerRebind(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N &&
            BridgeNotificationListener.isEnabled(context) &&
            BridgeNotificationListener.instance == null
        ) {
            runCatching {
                NotificationListenerService.requestRebind(
                    ComponentName(context, BridgeNotificationListener::class.java)
                )
                DiagnosticsLog.info("Service", "Requested NotificationListenerService rebind")
            }
        }
    }

    fun handleNotificationAction(action: NotificationAction) {
        BridgeNotificationListener.instance?.handleActionFromPc(action)
    }

    fun syncActiveNotifications(resetIcons: Boolean, silentHydrate: Boolean) {
        BridgeNotificationListener.instance?.syncAllActiveNotifications(
            resetIcons = resetIcons,
            silentHydrate = silentHydrate
        )
    }

    fun setAccessibilityCopyHintListener(cb: ((Boolean) -> Unit)?) {
        BridgerClipboardAccessibilityService.onCopyHint = cb
    }

    fun isAccessibilityEnabled(context: Context): Boolean =
        BridgerClipboardAccessibilityService.isEnabled(context)

    fun openAccessibilitySettingsIntent(): Intent? =
        Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    fun injectRemoteInput(
        kind: String,
        x: Float,
        y: Float,
        x2: Float,
        y2: Float,
        text: String,
        keycode: Int
    ): Boolean {
        val svc = BridgerClipboardAccessibilityService.instance ?: return false
        return when (kind) {
            "tap" -> svc.injectTap(x, y)
            "long_press" -> svc.injectLongPress(x, y)
            "swipe" -> svc.injectSwipe(x, y, x2, y2)
            "pinch" -> svc.injectPinch(x, y, zoomIn = keycode > 0)
            "keyevent" -> svc.injectGlobalKey(keycode)
            else -> false
        }
    }

    fun smsPermissionNames(): Array<String> = arrayOf(
        Manifest.permission.READ_PHONE_STATE,
        Manifest.permission.READ_SMS,
        Manifest.permission.SEND_SMS
    )

    fun hasReadLogsPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_LOGS) == PackageManager.PERMISSION_GRANTED

    fun hasSmsPermission(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED

    fun canDrawOverlays(context: Context): Boolean = Settings.canDrawOverlays(context)

    fun isLogWatcherRunning(): Boolean = logWatcherJob != null

    fun startLogcatClipboardWatcher(
        scope: CoroutineScope,
        shouldSkip: () -> Boolean,
        onCopyTrigger: () -> Unit
    ) {
        logWatcherJob?.cancel()
        logWatcherJob = scope.launch(Dispatchers.IO) {
            while (isActive) {
                val proc = runCatching {
                    ProcessBuilder(
                        "logcat", "-v", "brief", "-T", "1",
                        "ClipboardService:I",
                        "SemClipboardService:D",
                        "SemClipboard:D",
                        "ClipboardEx:D",
                        "ClipboardToast:D",
                        "ClipboardUIService:D",
                        "ClipBoard:D",
                        "ClipboardManager:D",
                        "Toast:I",
                        "IceCone:I",
                        "ClipboardOverlay:I",
                        "ClipboardOverlayController:I",
                        "ClipboardUIController:I",
                        "ClipboardListener:I",
                        "MiuiClipBoard:I",
                        "ClipboardServiceImpl:I",
                        "OplusClipboardService:I",
                        "*:S"
                    ).redirectErrorStream(true).start()
                }.getOrNull() ?: break
                logProc = proc
                try {
                    BufferedReader(InputStreamReader(proc.inputStream)).use { reader ->
                        while (isActive) {
                            val line = reader.readLine() ?: break
                            if (shouldSkip()) continue
                            val isCopyTrigger =
                                line.contains("Denying clipboard access") ||
                                    line.contains("SemClipboardToastController") ||
                                    line.contains("a success to copy to clipboard", ignoreCase = true) ||
                                    line.contains("setPrimaryClip") ||
                                    line.contains("onPrimaryClipChanged") ||
                                    line.contains("ClipboardOverlay") ||
                                    line.contains("ClipboardUIController") ||
                                    line.contains("ClipboardListener") ||
                                    line.contains("MiuiClipBoard") ||
                                    line.contains("OplusClipboard") ||
                                    line.contains("SemClipboard") ||
                                    line.contains("ClipboardEx") ||
                                    (line.contains("clipboard", ignoreCase = true) &&
                                        (line.contains("copied", ignoreCase = true) ||
                                            line.contains("addItem", ignoreCase = true) ||
                                            line.contains("setItem", ignoreCase = true)))
                            if (!isCopyTrigger) continue
                            onCopyTrigger()
                        }
                    }
                } catch (_: Exception) {
                } finally {
                    runCatching { proc.destroy() }
                    logProc = null
                }
                delay(1500L)
            }
        }
        DiagnosticsLog.info("Clipboard", "Zero-button cross-OEM READ_LOGS clipboard hook started (0% idle CPU)")
    }

    fun stopLogcatClipboardWatcher() {
        logWatcherJob?.cancel()
        logWatcherJob = null
        runCatching { logProc?.destroy() }
        logProc = null
    }

    fun isOverlayInFlight(): Boolean = overlayInFlight

    fun readClipboardViaOverlayFocus(
        context: Context,
        expectDelayedCommit: Boolean,
        isEnabled: () -> Boolean,
        onAttemptRead: (allowDoneOnDuplicate: Boolean) -> Boolean
    ) {
        if (!isEnabled() || overlayInFlight) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        if (!Settings.canDrawOverlays(context)) return
        overlayInFlight = true
        val handler = Handler(Looper.getMainLooper())
        handler.post {
            val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager ?: run {
                overlayInFlight = false
                return@post
            }
            var finished = false
            var viewRef: View? = null
            val pendingCallbacks = mutableListOf<Runnable>()
            fun cleanup() {
                if (finished) return
                finished = true
                pendingCallbacks.forEach { handler.removeCallbacks(it) }
                pendingCallbacks.clear()
                viewRef?.let { v -> runCatching { wm.removeViewImmediate(v) } }
                viewRef = null
                overlayInFlight = false
            }
            fun tryRead(allowDoneOnDuplicate: Boolean): Boolean {
                if (finished) return true
                val done = runCatching { onAttemptRead(allowDoneOnDuplicate) }.getOrDefault(false)
                if (done) cleanup()
                return done
            }
            val view = object : View(context) {
                override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
                    super.onWindowFocusChanged(hasWindowFocus)
                    if (hasWindowFocus && !finished) {
                        handler.post { tryRead(allowDoneOnDuplicate = !expectDelayedCommit) }
                        if (expectDelayedCommit) {
                            val delayed = Runnable { tryRead(allowDoneOnDuplicate = true) }
                            pendingCallbacks += delayed
                            handler.postDelayed(delayed, 220L)
                        }
                    }
                }
            }.apply {
                isFocusable = true
                isFocusableInTouchMode = true
            }
            viewRef = view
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
                alpha = 0.005f
                softInputMode = WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN
            }
            val added = runCatching {
                wm.addView(view, params)
                view.requestFocus()
                true
            }.getOrDefault(false)
            if (!added) {
                overlayInFlight = false
                return@post
            }
            val schedule = longArrayOf(60L, 150L, 300L, 520L, 850L, 1180L)
            for (delayMs in schedule) {
                val r = Runnable { tryRead(allowDoneOnDuplicate = !expectDelayedCommit || delayMs >= 520L) }
                pendingCallbacks += r
                handler.postDelayed(r, delayMs)
            }
            val hardCap = Runnable {
                if (!finished) {
                    tryRead(allowDoneOnDuplicate = true)
                    cleanup()
                }
            }
            pendingCallbacks += hardCap
            handler.postDelayed(hardCap, 1400L)
        }
    }

    fun initTermux(context: Context, session: SessionClient, clipboard: ClipboardModule) {
        if (termuxBridge == null) {
            termuxBridge = TermuxBridge(context, session, clipboard)
        }
    }

    fun startTermux(scope: CoroutineScope) {
        termuxBridge?.start(scope)
    }

    fun stopTermux() {
        termuxBridge?.stop()
    }

    fun runTermuxScript(path: String, args: String, background: Boolean = true): Boolean =
        termuxBridge?.runTermuxScript(path, args, background) == true

    fun termuxLocalToken(): String = termuxBridge?.localToken.orEmpty()

    fun sendSmsList(context: Context, session: SessionClient, scope: CoroutineScope, req: SmsSyncRequest) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
            DiagnosticsLog.warn("SMS", "READ_SMS permission not granted; enable in Health tab")
            return
        }
        val builder = SmsThreadList.newBuilder()
        val limit = if (req.limit <= 0) 40 else req.limit.coerceAtMost(100)
        runCatching {
            val proj = arrayOf(
                Telephony.Sms._ID,
                Telephony.Sms.THREAD_ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
                Telephony.Sms.TYPE,
                Telephony.Sms.READ
            )
            context.contentResolver.query(
                Telephony.Sms.CONTENT_URI,
                proj,
                null,
                null,
                "${Telephony.Sms.DATE} DESC"
            )?.use { c ->
                var count = 0
                while (c.moveToNext() && count < limit) {
                    val addr = c.getString(2).orEmpty()
                    builder.addMessages(
                        SmsMessageItem.newBuilder()
                            .setId(c.getLong(0))
                            .setThreadId(c.getLong(1))
                            .setAddress(addr)
                            .setContactName(addr)
                            .setBody(c.getString(3).orEmpty())
                            .setTimestampMs(c.getLong(4))
                            .setIsOutgoing(c.getInt(5) == Telephony.Sms.MESSAGE_TYPE_SENT)
                            .setIsRead(c.getInt(6) == 1)
                    )
                    count++
                }
            }
        }
        session.sendEnvelope(scope) { setSmsThreads(builder) }
    }

    fun sendSms(context: Context, req: SmsSendRequest) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            DiagnosticsLog.warn("SMS", "SEND_SMS permission not granted")
            return
        }
        runCatching {
            val sms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                context.getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
            sms.sendTextMessage(req.address, null, req.body, null, null)
            DiagnosticsLog.info("SMS", "Sent SMS to ${req.address}")
        }.onFailure { err ->
            DiagnosticsLog.warn("SMS", "SMS send failed: ${err.message}")
        }
    }

    @SuppressLint("MissingPermission")
    fun handleCallCommand(context: Context, cmd: CallCommand) {
        val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager ?: return
        runCatching {
            when (cmd.action) {
                CallAction.CALL_ACCEPT -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                        ContextCompat.checkSelfPermission(context, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED
                    ) {
                        @Suppress("DEPRECATION")
                        telecom.acceptRingingCall()
                    }
                }
                CallAction.CALL_REJECT, CallAction.CALL_HANGUP -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                        ContextCompat.checkSelfPermission(context, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED
                    ) {
                        @Suppress("DEPRECATION")
                        telecom.endCall()
                    }
                }
                CallAction.CALL_QUICK_SMS -> {
                    val target = lastIncomingNumber
                    if (target.isNotBlank() && cmd.quickSmsText.isNotBlank()) {
                        sendSms(context, SmsSendRequest.newBuilder().setAddress(target).setBody(cmd.quickSmsText).build())
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
                        ContextCompat.checkSelfPermission(context, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED
                    ) {
                        @Suppress("DEPRECATION")
                        telecom.endCall()
                    }
                }
                else -> {}
            }
        }
    }

    fun registerPhoneStateReceiver(context: Context, session: SessionClient, scope: CoroutineScope) {
        val rx = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
                val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
                @Suppress("DEPRECATION")
                val number = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER).orEmpty()
                if (number.isNotBlank()) lastIncomingNumber = number
                val status = when (stateStr) {
                    TelephonyManager.EXTRA_STATE_RINGING -> CallStatus.CALL_RINGING
                    TelephonyManager.EXTRA_STATE_OFFHOOK -> CallStatus.CALL_OFFHOOK
                    else -> {
                        lastIncomingNumber = ""
                        CallStatus.CALL_IDLE
                    }
                }
                session.sendEnvelope(scope) {
                    setCallEvent(
                        CallEvent.newBuilder()
                            .setStatus(status)
                            .setPhoneNumber(number)
                            .setDisplayName(number.ifBlank { "Phone Call" })
                    )
                }
            }
        }
        phoneStateReceiver = rx
        runCatching {
            context.registerReceiver(rx, IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED))
        }
    }

    fun unregisterPhoneStateReceiver(context: Context) {
        phoneStateReceiver?.let { runCatching { context.unregisterReceiver(it) } }
        phoneStateReceiver = null
    }
}
