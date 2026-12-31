package io.bridgerdroid.app.modules

import android.app.Notification
import android.app.Person
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.graphics.drawable.Icon
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.google.protobuf.ByteString
import io.bridgerdroid.app.core.DiagnosticsLog
import io.bridgerdroid.app.proto.NotificationAction
import io.bridgerdroid.app.proto.NotificationActionButton
import io.bridgerdroid.app.proto.NotificationEvent
import io.bridgerdroid.app.proto.NotificationOp
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Mirrors EVERY notification from Android — including Android System, SystemUI,
 * Samsung One UI, ongoing notifications, app icons, small status icons, large avatars,
 * big-picture images, MessagingStyle conversations, progress bars, and channel metadata.
 * Only skips BridgerDroid's own persistent foreground service notification to prevent loops.
 */
class BridgeNotificationListener : NotificationListenerService() {
    private val sentIconPackages = ConcurrentHashMap.newKeySet<String>()
    private val lastMediaHash = ConcurrentHashMap<String, String>()
    private val lastContentDigest = ConcurrentHashMap<String, String>()
    private val recentGlobalContent = ConcurrentHashMap<String, Long>()
    private val actionMap = ConcurrentHashMap<String, Notification.Action>()

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        DiagnosticsLog.info("NotifListener", "Connected — mirroring ALL notifications with icons & images")
        syncAllActiveNotifications(resetIcons = true, silentHydrate = true)
    }

    override fun onListenerDisconnected() {
        if (instance === this) instance = null
        // Automatically ask Android / One UI to rebind so mirrored notifications never silently die!
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isEnabled(this)) {
            runCatching {
                requestRebind(ComponentName(this, BridgeNotificationListener::class.java))
                DiagnosticsLog.info("NotifListener", "Disconnected — requested automatic rebind")
            }
        }
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val notif = sbn ?: return
        if (notif.packageName == packageName) return
        emitNotification(notif, NotificationOp.NOTIF_POSTED, forceMedia = false)
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        val notif = sbn ?: return
        if (notif.packageName == packageName) return
        actionMap.keys.removeIf { it.startsWith("${notif.key}::") }
        lastMediaHash.remove(notif.key)
        lastContentDigest.remove(notif.key)
        val event = NotificationEvent.newBuilder()
            .setKey(notif.key)
            .setOp(NotificationOp.NOTIF_REMOVED)
            .setPackageName(notif.packageName)
            .build()
        onNotificationEvent?.invoke(event)
    }

    fun syncAllActiveNotifications(resetIcons: Boolean = false, silentHydrate: Boolean = false) {
        if (resetIcons) {
            sentIconPackages.clear()
            if (!silentHydrate) {
                lastMediaHash.clear()
                lastContentDigest.clear()
            }
        }
        runCatching {
            activeNotifications?.forEach { sbn ->
                if (sbn.packageName != packageName) {
                    emitNotification(
                        sbn,
                        NotificationOp.NOTIF_POSTED,
                        forceMedia = resetIcons && !silentHydrate,
                        forceSilent = silentHydrate
                    )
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
        if (action.actionKey == "__open__") {
            // Try opening the notification's contentIntent on the phone
            runCatching {
                val sbn = activeNotifications?.firstOrNull { it.key == action.key }
                val pi = sbn?.notification?.contentIntent
                if (pi != null) {
                    pi.send()
                } else if (sbn != null) {
                    packageManager.getLaunchIntentForPackage(sbn.packageName)?.let {
                        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(it)
                    }
                }
            }.onFailure { DiagnosticsLog.warn("NotifListener", "Open failed: ${it.message}") }
            return
        }
        val act = actionMap["${action.key}::${action.actionKey}"] ?: return
        runCatching {
            val fillIn = Intent()
            val inputs = act.remoteInputs
            if (!inputs.isNullOrEmpty() && action.replyText.isNotEmpty()) {
                val bundle = Bundle()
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

    private fun emitNotification(
        sbn: StatusBarNotification,
        op: NotificationOp,
        forceMedia: Boolean,
        forceSilent: Boolean = false
    ) {
        val n = sbn.notification ?: return
        val extras = n.extras ?: return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TITLE_BIG)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()
            ?: ""

        // Extract MessagingStyle messages if present
        val msgLines = ArrayList<String>()
        var messagingSenderIcon: Icon? = null
        runCatching {
            @Suppress("DEPRECATION")
            val rawMsgs = extras.getParcelableArray(Notification.EXTRA_MESSAGES)
            if (rawMsgs != null) {
                for (entry in rawMsgs.takeLast(12)) {
                    val b = entry as? Bundle ?: continue
                    val text = b.getCharSequence("text")?.toString().orEmpty()
                    var senderName = b.getCharSequence("sender")?.toString().orEmpty()
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        @Suppress("DEPRECATION")
                        val senderObj = b.getParcelable<Person>("sender_person")
                        if (senderObj != null) {
                            senderName = senderObj.name?.toString().orEmpty().ifBlank { senderName }
                            if (senderObj.icon != null) {
                                messagingSenderIcon = senderObj.icon
                            }
                        }
                    }
                    if (text.isNotBlank()) {
                        msgLines.add(if (senderName.isNotBlank()) "$senderName: $text" else text)
                    }
                }
            }
        }

        // InboxStyle lines fallback
        if (msgLines.isEmpty()) {
            extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
                ?.mapNotNull { it?.toString()?.takeIf { s -> s.isNotBlank() } }
                ?.takeLast(12)
                ?.let { msgLines.addAll(it) }
        }

        val body = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
            ?: msgLines.lastOrNull()
            ?: n.tickerText?.toString()
            ?: ""

        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_INFO_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)?.toString()
            ?: ""

        // Forward OTP if present
        OtpParser.extractOtp(sbn.packageName, title, body)?.let { parsed ->
            onOtpDetected?.invoke(parsed)
        }

        // Skip FLAG_GROUP_SUMMARY twins (WhatsApp / Telegram / Gmail emit both child + summary with different keys!)
        val isGroupSummary = (n.flags and Notification.FLAG_GROUP_SUMMARY) != 0
        if (title.isBlank() && body.isBlank() && subText.isBlank() && msgLines.isEmpty()) return
        if (isGroupSummary) {
            val hasChildSibling = runCatching {
                val grp = sbn.groupKey
                !grp.isNullOrBlank() && activeNotifications?.any { other ->
                    other.key != sbn.key &&
                        other.packageName == sbn.packageName &&
                        other.groupKey == grp &&
                        (other.notification.flags and Notification.FLAG_GROUP_SUMMARY) == 0
                } == true
            }.getOrDefault(false)
            if (hasChildSibling || msgLines.isEmpty()) {
                return
            }
        }

        // Cross-key content deduplication (prevents twin WhatsApp/system alerts inside 12s window)
        val normKey = "${sbn.packageName}|${title.trim().lowercase()}|${body.trim().lowercase()}"
        val nowMs = System.currentTimeMillis()
        if (!forceMedia) {
            val prevAt = recentGlobalContent[normKey]
            if (prevAt != null && nowMs - prevAt < 12_000L) {
                return
            }
        }
        recentGlobalContent[normKey] = nowMs
        if (recentGlobalContent.size > 160) {
            recentGlobalContent.entries.removeIf { nowMs - it.value > 30_000L }
        }

        val appName = runCatching {
            val ai = packageManager.getApplicationInfo(sbn.packageName, 0)
            packageManager.getApplicationLabel(ai).toString()
        }.getOrDefault(sbn.packageName)

        val ranking = Ranking()
        val hasRanking = runCatching { currentRanking?.getRanking(sbn.key, ranking) == true }.getOrDefault(false)
        val channelName = if (hasRanking && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ranking.channel?.name?.toString().orEmpty()
        } else ""
        val importance = if (hasRanking && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ranking.importance
        } else {
            @Suppress("DEPRECATION")
            n.priority + 3 // normalize roughly to 1..5
        }
        val isSilent = forceSilent || importance <= 2 || (n.flags and Notification.FLAG_ONLY_ALERT_ONCE) != 0 && importance <= 2

        val progMax = extras.getInt(Notification.EXTRA_PROGRESS_MAX, 0)
        val progCur = extras.getInt(Notification.EXTRA_PROGRESS, 0)
        val progIndet = extras.getBoolean(Notification.EXTRA_PROGRESS_INDETERMINATE, false)

        // Deduplicate unchanged refreshes (e.g. Android posting identical ongoing tick)
        val contentDigest = "$title|$body|$subText|${msgLines.joinToString("\u001F")}|$progCur/$progMax/$progIndet"
        if (!forceMedia && lastContentDigest[sbn.key] == contentDigest) {
            return
        }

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
            .setCategory(n.category.orEmpty())
            .setProgressMax(progMax)
            .setProgressCurrent(progCur)
            .setProgressIndeterminate(progIndet)
            .setChannelName(channelName)
            .setPostTimeMs(sbn.postTime)
            .setPriority(importance)
            .setAccentColorArgb(n.color)
            .addAllMessageLines(msgLines)
            .setIsGroupSummary(isGroupSummary)
            .setBadgeCount(n.number.coerceAtLeast(0))
            .setIsClearable(sbn.isClearable)
            .setIsSilent(isSilent)

        // Always guarantee app icon is sent whenever missing or when forceMedia resets
        val needAppIcon = forceMedia || !sentIconPackages.contains(sbn.packageName)
        if (needAppIcon) {
            extractAppIconPng(sbn.packageName, 72)?.let {
                builder.appIconPng = ByteString.copyFrom(it)
            }
        }

        // Small notification icon (exact icon Android draws in status bar / header, e.g., USB / charging / app glyph)
        val smallBytes = extractSmallIconPng(sbn, n, 48)
        if (smallBytes != null) {
            builder.smallIconPng = ByteString.copyFrom(smallBytes)
        }

        // Large icon (avatar, album art, sender photo) + BigPicture (WhatsApp photo, screenshot, news preview)
        val largeBytes = extractLargeIconPng(sbn.packageName, n, messagingSenderIcon, 128)
        val bigPicBytes = extractBigPictureWebpOrJpeg(sbn.packageName, extras, 640)

        val mediaSig = buildMediaSignature(largeBytes, bigPicBytes)
        val mediaChanged = forceMedia || lastMediaHash[sbn.key] != mediaSig
        if (mediaChanged) {
            if (largeBytes != null) builder.largeIconPng = ByteString.copyFrom(largeBytes)
            if (bigPicBytes != null) builder.bigPicturePng = ByteString.copyFrom(bigPicBytes)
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

        val sent = onNotificationEvent?.invoke(builder.build()) == true
        if (sent) {
            lastContentDigest[sbn.key] = contentDigest
            if (needAppIcon && builder.appIconPng.size() > 0) {
                sentIconPackages.add(sbn.packageName)
            }
            if (mediaChanged && mediaSig.isNotEmpty()) {
                lastMediaHash[sbn.key] = mediaSig
            }
        }
    }

    private fun buildMediaSignature(large: ByteArray?, big: ByteArray?): String {
        if (large == null && big == null) return ""
        val md = MessageDigest.getInstance("SHA-256")
        if (large != null) md.update(large)
        md.update(0)
        if (big != null) md.update(big)
        return md.digest().take(8).joinToString("") { "%02x".format(it) }
    }

    private fun extractAppIconPng(pkg: String, sizePx: Int): ByteArray? = runCatching {
        val drawable = packageManager.getApplicationIcon(pkg)
        drawableToPngBytes(drawable, sizePx)
    }.getOrNull()

    private fun extractSmallIconPng(sbn: StatusBarNotification, n: Notification, sizePx: Int): ByteArray? =
        runCatching {
            val icon = n.smallIcon ?: return@runCatching null
            val pkgCtx = runCatching {
                createPackageContext(sbn.packageName, 0)
            }.getOrNull() ?: return@runCatching null
            val drawable = runCatching { icon.loadDrawable(pkgCtx) }.getOrNull() ?: return@runCatching null
            val mutable = drawable.mutate()
            val accent = if (n.color != Notification.COLOR_DEFAULT && Color.alpha(n.color) > 0) {
                n.color
            } else {
                Color.WHITE
            }
            mutable.setTint(accent)
            drawableToPngBytes(mutable, sizePx)
        }.getOrNull()

    private fun extractLargeIconPng(
        pkg: String,
        n: Notification,
        messagingIcon: Icon?,
        sizePx: Int
    ): ByteArray? = runCatching {
        val icon = n.getLargeIcon() ?: messagingIcon ?: return@runCatching null
        val pkgCtx = runCatching { createPackageContext(pkg, 0) }.getOrNull() ?: this
        val drawable = runCatching { icon.loadDrawable(pkgCtx) }.getOrNull() ?: return@runCatching null
        drawableToPngBytes(drawable, sizePx)
    }.getOrNull()

    private fun extractBigPictureWebpOrJpeg(pkg: String, extras: Bundle, maxDim: Int): ByteArray? =
        runCatching {
            val bmp: Bitmap? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                @Suppress("DEPRECATION")
                val picIcon = extras.getParcelable<Icon>(Notification.EXTRA_PICTURE_ICON)
                if (picIcon != null) {
                    val pkgCtx = runCatching { createPackageContext(pkg, 0) }.getOrDefault(this)
                    val d = picIcon.loadDrawable(pkgCtx)
                    if (d != null) drawableToBitmap(d, maxDim) else null
                } else null
            } else null

            val resolved = bmp ?: run {
                @Suppress("DEPRECATION")
                extras.getParcelable<Bitmap>(Notification.EXTRA_PICTURE)
            } ?: return@runCatching null

            val scaled = scaleDownBitmap(resolved, maxDim)
            val out = ByteArrayOutputStream()
            val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Bitmap.CompressFormat.WEBP_LOSSY
            } else {
                @Suppress("DEPRECATION")
                Bitmap.CompressFormat.WEBP
            }
            scaled.compress(format, 82, out)
            if (scaled !== resolved && !scaled.isRecycled) scaled.recycle()
            if (bmp != null && scaled !== bmp && !bmp.isRecycled) bmp.recycle()
            val bytes = out.toByteArray()
            if (bytes.size > 400_000) {
                // Re-encode slightly tighter JPEG if exceptionally dense
                val smaller = scaleDownBitmap(resolved, 480)
                val out2 = ByteArrayOutputStream()
                smaller.compress(Bitmap.CompressFormat.JPEG, 72, out2)
                if (smaller !== resolved && !smaller.isRecycled) smaller.recycle()
                out2.toByteArray()
            } else {
                bytes
            }
        }.getOrNull()

    private fun drawableToPngBytes(drawable: Drawable, sizePx: Int): ByteArray {
        val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        drawable.setBounds(0, 0, sizePx, sizePx)
        drawable.draw(canvas)
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 90, out)
        bmp.recycle()
        return out.toByteArray()
    }

    private fun drawableToBitmap(drawable: Drawable, maxDim: Int): Bitmap {
        val iw = drawable.intrinsicWidth.takeIf { it > 0 } ?: maxDim
        val ih = drawable.intrinsicHeight.takeIf { it > 0 } ?: maxDim
        val ratio = (maxDim.toFloat() / maxOf(iw, ih)).coerceAtMost(1f)
        val w = (iw * ratio).toInt().coerceAtLeast(1)
        val h = (ih * ratio).toInt().coerceAtLeast(1)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        drawable.setBounds(0, 0, w, h)
        drawable.draw(canvas)
        return bmp
    }

    private fun scaleDownBitmap(src: Bitmap, maxDim: Int): Bitmap {
        val maxSide = maxOf(src.width, src.height)
        if (maxSide <= maxDim) return src
        val ratio = maxDim.toFloat() / maxSide.toFloat()
        val w = (src.width * ratio).toInt().coerceAtLeast(1)
        val h = (src.height * ratio).toInt().coerceAtLeast(1)
        return Bitmap.createScaledBitmap(src, w, h, true)
    }

    companion object {
        @Volatile var instance: BridgeNotificationListener? = null
        @Volatile var onOtpDetected: ((OtpParser.ParsedOtp) -> Unit)? = null
        @Volatile var onNotificationEvent: ((NotificationEvent) -> Boolean)? = null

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
