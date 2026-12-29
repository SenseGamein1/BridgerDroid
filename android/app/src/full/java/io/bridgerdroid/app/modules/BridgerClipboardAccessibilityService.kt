package io.bridgerdroid.app.modules

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.ComponentName
import android.content.Context
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import io.bridgerdroid.app.core.DiagnosticsLog

/**
 * Optional, opt-in zero-ADB auto-clipboard trigger.
 * Never reads screen content (canRetrieveWindowContent=false) — only detects copy gestures/toasts
 * and notifies ClipboardModule to grab the new clipboard item via focus overlay.
 */
class BridgerClipboardAccessibilityService : AccessibilityService() {
    @Volatile private var lastTriggerMs = 0L

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        serviceInfo = serviceInfo?.apply {
            flags = flags or AccessibilityServiceInfo.DEFAULT
        }
        DiagnosticsLog.info("Clipboard", "Accessibility auto-clipboard fallback connected")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val ev = event ?: return
        if (ev.packageName?.toString() == packageName) return
        val now = System.currentTimeMillis()
        if (now - lastTriggerMs < 500L) return

        // NEVER listen to TYPE_VIEW_TEXT_SELECTION_CHANGED or keystrokes!
        // Only trigger on explicit copy/cut buttons or "copied to clipboard" system announcements.
        val isClickHint = ev.eventType == AccessibilityEvent.TYPE_VIEW_CLICKED
        val shouldTrigger = when (ev.eventType) {
            AccessibilityEvent.TYPE_VIEW_CLICKED -> {
                val txt = buildString {
                    ev.text.forEach { append(it).append(' ') }
                    ev.contentDescription?.let { append(it) }
                }.trim().lowercase()
                txt == "copy" || txt == "cut" || txt.contains("copy link") || txt.contains("copy text") ||
                    txt.contains("copy image") || txt.contains("copy url") || txt.contains("copy address") ||
                    txt.contains("copy code") || txt.contains("copied")
            }
            AccessibilityEvent.TYPE_NOTIFICATION_STATE_CHANGED,
            AccessibilityEvent.TYPE_ANNOUNCEMENT -> {
                val txt = ev.text.joinToString(" ").lowercase()
                txt.contains("copied to clipboard") || txt.contains("saved to clipboard") ||
                    txt.contains("link copied") || txt.contains("text copied") || txt == "copied"
            }
            else -> false
        }

        if (shouldTrigger) {
            lastTriggerMs = now
            onCopyHint?.invoke(isClickHint)
        }
    }

    override fun onInterrupt() {}

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    companion object {
        @Volatile var instance: BridgerClipboardAccessibilityService? = null
        @Volatile var onCopyHint: ((isClickHint: Boolean) -> Unit)? = null

        fun isEnabled(context: Context): Boolean {
            val enabled = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            ).orEmpty()
            val cn = ComponentName(context, BridgerClipboardAccessibilityService::class.java)
            return enabled.contains(cn.flattenToString()) || enabled.contains(cn.flattenToShortString())
        }
    }
}
