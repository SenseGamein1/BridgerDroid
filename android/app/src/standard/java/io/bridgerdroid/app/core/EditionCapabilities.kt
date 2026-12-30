package io.bridgerdroid.app.core

import android.content.Context
import android.content.Intent
import io.bridgerdroid.app.modules.ClipboardModule
import io.bridgerdroid.app.modules.OtpParser
import io.bridgerdroid.app.proto.CallCommand
import io.bridgerdroid.app.proto.NotificationAction
import io.bridgerdroid.app.proto.NotificationEvent
import io.bridgerdroid.app.proto.SmsSendRequest
import io.bridgerdroid.app.proto.SmsSyncRequest
import kotlinx.coroutines.CoroutineScope

object EditionCapabilities {
    fun bindNotificationCallbacks(
        onOtp: (OtpParser.ParsedOtp) -> Unit,
        onEvent: (NotificationEvent) -> Boolean
    ) {}

    fun clearNotificationCallbacks() {}

    fun isNotificationListenerEnabled(context: Context): Boolean = false

    fun openNotificationListenerSettingsIntent(): Intent? = null

    fun requestNotificationListenerRebind(context: Context) {}

    fun handleNotificationAction(action: NotificationAction) {}

    fun syncActiveNotifications(resetIcons: Boolean, silentHydrate: Boolean) {}

    fun setAccessibilityCopyHintListener(cb: ((Boolean) -> Unit)?) {}

    fun isAccessibilityEnabled(context: Context): Boolean = false

    fun openAccessibilitySettingsIntent(): Intent? = null

    fun injectRemoteInput(
        kind: String,
        x: Float,
        y: Float,
        x2: Float,
        y2: Float,
        text: String,
        keycode: Int
    ): Boolean = false

    fun smsPermissionNames(): Array<String> = emptyArray()

    fun hasReadLogsPermission(context: Context): Boolean = false

    fun hasSmsPermission(context: Context): Boolean = false

    fun canDrawOverlays(context: Context): Boolean = false

    fun isLogWatcherRunning(): Boolean = false

    fun startLogcatClipboardWatcher(
        scope: CoroutineScope,
        shouldSkip: () -> Boolean,
        onCopyTrigger: () -> Unit
    ) {}

    fun stopLogcatClipboardWatcher() {}

    fun isOverlayInFlight(): Boolean = false

    fun readClipboardViaOverlayFocus(
        context: Context,
        expectDelayedCommit: Boolean,
        isEnabled: () -> Boolean,
        onAttemptRead: (allowDoneOnDuplicate: Boolean) -> Boolean
    ) {}

    fun initTermux(context: Context, session: SessionClient, clipboard: ClipboardModule) {}

    fun startTermux(scope: CoroutineScope) {}

    fun stopTermux() {}

    fun runTermuxScript(path: String, args: String, background: Boolean = true): Boolean = false

    fun termuxLocalToken(): String = ""

    fun sendSmsList(context: Context, session: SessionClient, scope: CoroutineScope, req: SmsSyncRequest) {}

    fun sendSms(context: Context, req: SmsSendRequest) {}

    fun handleCallCommand(context: Context, cmd: CallCommand) {}

    fun registerPhoneStateReceiver(context: Context, session: SessionClient, scope: CoroutineScope) {}

    fun unregisterPhoneStateReceiver(context: Context) {}
}
