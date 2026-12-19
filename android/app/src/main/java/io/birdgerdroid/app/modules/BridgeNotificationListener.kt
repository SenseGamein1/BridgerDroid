package io.birdgerdroid.app.modules

import android.app.Notification
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.google.protobuf.ByteString
import io.birdgerdroid.app.core.DiagnosticsLog
import io.birdgerdroid.app.proto.NotificationAction
import io.birdgerdroid.app.proto.NotificationActionButton
import io.birdgerdroid.app.proto.NotificationEvent
import io.birdgerdroid.app.proto.NotificationOp
import java.io.ByteArrayOutputStream
import java.util.concurrent.ConcurrentHashMap

/**
 * Mirrors EVERY notification from Android — including Android System, SystemUI,
 * Samsung One UI, and ongoing notifications — to Windows. Only skips BirdgerDroid's
 * own persistent foreground service notification to prevent mirroring loops.
 */
class BridgeNotificationListener : NotificationListenerService() {
    private val sentIconPackages = ConcurrentHashMap.newKeySet<String>()
    private val actionMap = ConcurrentHashMap<String, Notification.Action>()

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        DiagnosticsLog.info("NotifListener", "Connected — mirroring ALL notifications incl. Android System")
        syncAllActiveNotifications()
    }

    override fun onListenerDisconnected() {
        if (instance === this) instance = null
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val notif = sbn ?: return
        if (notif.packageName == packageName) return
        emitNotification(notif, NotificationOp.NOTIF_POSTED)
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        val notif = sbn ?: return
        if (notif.packageName == packageName) return
        actionMap.keys.removeIf { it.startsWith("${notif.key}::") }
        val event = NotificationEvent.newBuilder()
            .setKey(notif.key)
            .setOp(NotificationOp.NOTIF_REMOVED)
            .setPackageName(notif.packageName)
            .build()
        onNotificationEvent?.invoke(event)
    }

    fun syncAllActiveNotifications() {
        runCatching {
            activeNotifications?.forEach { sbn ->
                if (sbn.packageName != packageName) {
                    emitNotification(sbn, NotificationOp.NOTIF_POSTED)
                }
            }
        }
    }

    fun handleActionFromPc(action: NotificationAction) {
        if (action.actionKey == "__dismiss__") {
            runCatching { cancelNotification(action.key) }
                .onFailure { DiagnosticsLog.warn("NotifListener", "Dismiss failed: ${it.message}") }
            return
        }
        val act = actionMap["${action.key}::${action.actionKey}"] ?: return
        runCatching {
            val fillIn = Intent()
            val inputs = act.remoteInputs
            if (!inputs.isNullOrEmpty() && action.replyText.isNotEmpty()) {
                val bundle = android.os.Bundle()
                for (ri in inputs) {
                    bundle.putCharSequence(ri.resultKey, action.replyText)
                }
                RemoteInput.addResultsToIntent(inputs, fillIn, bundle)
            }
            act.actionIntent.send(this, 0, fillIn)
            DiagnosticsLog.info("NotifListener", "Executed notification action '${act.title}'")
        }.onFailure { err ->
            DiagnosticsLog.warn("NotifListener", "Action send failed: ${err.message}")
        }
    }

    private fun emitNotification(sbn: StatusBarNotification, op: NotificationOp) {
        val n = sbn.notification ?: return
        val extras = n.extras ?: return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()
            ?: ""
        val linesText = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.joinToString("\n") { it.toString() }
            .orEmpty()
        val body = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
            ?: linesText.ifBlank { null }
            ?: n.tickerText?.toString()
            ?: ""
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_INFO_TEXT)?.toString()
            ?: ""

        // Forward OTP if present
        OtpParser.extractOtp(sbn.packageName, title, body)?.let { parsed ->
            onOtpDetected?.invoke(parsed)
        }

        // Skip completely empty group summary headers ONLY if no title/body/subtext exist
        if (title.isBlank() && body.isBlank() && subText.isBlank()) return

        val appName = runCatching {
            val ai = packageManager.getApplicationInfo(sbn.packageName, 0)
            packageManager.getApplicationLabel(ai).toString()
        }.getOrDefault(sbn.packageName)

        val builder = NotificationEvent.newBuilder()
            .setKey(sbn.key)
            .setOp(op)
            .setPackageName(sbn.packageName)
            .setAppName(appName)
            .setTitle(title)
            .setText(body)
            .setSubText(subText)
            .setGroupKey(sbn.groupKey.orEmpty())
            .setIsOngoing(sbn.isOngoing)

        if (sentIconPackages.add(sbn.packageName)) {
            extractAppIconPng(sbn.packageName)?.let {
                builder.appIconPng = ByteString.copyFrom(it)
            }
        }

        n.actions?.forEachIndexed { idx, act ->
            val actKey = "act_$idx"
            actionMap["${sbn.key}::$actKey"] = act
            val supportsReply = !act.remoteInputs.isNullOrEmpty()
            builder.addActions(
                NotificationActionButton.newBuilder()
                    .setActionKey(actKey)
                    .setTitle(act.title?.toString().orEmpty().ifBlank { "Action" })
                    .setSupportsInlineReply(supportsReply)
            )
        }

        onNotificationEvent?.invoke(builder.build())
    }

    private fun extractAppIconPng(pkg: String): ByteArray? = runCatching {
        val drawable = packageManager.getApplicationIcon(pkg)
        val bmp = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        drawable.setBounds(0, 0, 48, 48)
        drawable.draw(canvas)
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 90, out)
        bmp.recycle()
        out.toByteArray()
    }.getOrNull()

    companion object {
        @Volatile var instance: BridgeNotificationListener? = null
        @Volatile var onOtpDetected: ((OtpParser.ParsedOtp) -> Unit)? = null
        @Volatile var onNotificationEvent: ((NotificationEvent) -> Unit)? = null

        fun isEnabled(context: Context): Boolean {
            val flat = Settings.Secure.getString(
                context.contentResolver,
                "enabled_notification_listeners"
            ).orEmpty()
            val cn = ComponentName(context, BridgeNotificationListener::class.java)
            return flat.contains(cn.flattenToString()) || flat.contains(cn.flattenToShortString())
        }

        fun openSettingsIntent(): Intent =
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
    }
}
