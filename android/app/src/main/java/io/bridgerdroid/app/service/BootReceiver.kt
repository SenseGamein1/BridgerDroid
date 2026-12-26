package io.bridgerdroid.app.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.bridgerdroid.app.core.DiagnosticsLog

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (
            action == Intent.ACTION_BOOT_COMPLETED ||
            action == Intent.ACTION_LOCKED_BOOT_COMPLETED ||
            action == Intent.ACTION_MY_PACKAGE_REPLACED ||
            action == "android.intent.action.QUICKBOOT_POWERON"
        ) {
            runCatching {
                BridgeForegroundService.start(context)
                DiagnosticsLog.info("Boot", "Auto-started BridgeForegroundService on $action")
            }.onFailure { err ->
                DiagnosticsLog.warn("Boot", "Background start deferred by OS: ${err.message}")
            }
        }
    }
}
