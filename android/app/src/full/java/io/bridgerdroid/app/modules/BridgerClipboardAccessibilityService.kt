package io.bridgerdroid.app.modules

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.accessibilityservice.GestureDescription
import android.content.ComponentName
import android.content.Context
import android.graphics.Path
import android.os.Build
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

    private fun clampX(v: Float): Float {
        val maxW = resources.displayMetrics.widthPixels.coerceAtLeast(100).toFloat() - 1f
        return v.coerceIn(1f, maxW)
    }

    private fun clampY(v: Float): Float {
        val maxH = resources.displayMetrics.heightPixels.coerceAtLeast(100).toFloat() - 1f
        return v.coerceIn(1f, maxH)
    }

    fun injectTap(x: Float, y: Float): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        if (!x.isFinite() || !y.isFinite()) return false
        val path = Path().apply { moveTo(clampX(x), clampY(y)) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, 45L))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun injectLongPress(x: Float, y: Float, durationMs: Long = 520L): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        if (!x.isFinite() || !y.isFinite()) return false
        val cx = clampX(x)
        val cy = clampY(y)
        val path = Path().apply { moveTo(cx, cy) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, durationMs.coerceIn(400L, 1200L)))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun injectSwipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long = 220L): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        if (!x1.isFinite() || !y1.isFinite() || !x2.isFinite() || !y2.isFinite()) return false
        val path = Path().apply {
            moveTo(clampX(x1), clampY(y1))
            lineTo(clampX(x2), clampY(y2))
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, durationMs.coerceIn(60L, 800L)))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun injectPinch(cx: Float, cy: Float, zoomIn: Boolean): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        if (!cx.isFinite() || !cy.isFinite()) return false
        val minSpan = 60f
        val maxSpan = (minOf(resources.displayMetrics.widthPixels, resources.displayMetrics.heightPixels) * 0.22f).coerceIn(110f, 260f)
        val startOff = if (zoomIn) minSpan else maxSpan
        val endOff = if (zoomIn) maxSpan else minSpan
        val p1 = Path().apply {
            moveTo(clampX(cx - startOff), clampY(cy - startOff))
            lineTo(clampX(cx - endOff), clampY(cy - endOff))
        }
        val p2 = Path().apply {
            moveTo(clampX(cx + startOff), clampY(cy + startOff))
            lineTo(clampX(cx + endOff), clampY(cy + endOff))
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(p1, 0L, 220L))
            .addStroke(GestureDescription.StrokeDescription(p2, 0L, 220L))
            .build()
        return dispatchGesture(gesture, null, null)
    }

    fun injectGlobalKey(keycode: Int): Boolean = when (keycode) {
        4 -> performGlobalAction(GLOBAL_ACTION_BACK)
        3 -> performGlobalAction(GLOBAL_ACTION_HOME)
        187 -> performGlobalAction(GLOBAL_ACTION_RECENTS)
        26 -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN) else false
        else -> false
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
