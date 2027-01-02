package io.bridgerdroid.app.tiles

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import io.bridgerdroid.app.R
import io.bridgerdroid.app.service.BridgeForegroundService
import io.bridgerdroid.app.ui.MainActivity

/**
 * Material You Home Screen Widget (4x1): Status + Wake / Lock / Trackpad / Share buttons.
 */
class BridgerWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        for (id in appWidgetIds) {
            val views = RemoteViews(context.packageName, R.layout.widget_bridgerdroid)

            val wakeIntent = Intent(context, BridgeForegroundService::class.java).setAction(BridgeForegroundService.ACTION_WAKE_PC)
            val lockIntent = Intent(context, BridgeForegroundService::class.java).setAction(BridgeForegroundService.ACTION_LOCK_PC)
            val wakePi = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                PendingIntent.getForegroundService(context, 201, wakeIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            } else {
                PendingIntent.getService(context, 201, wakeIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            }
            val lockPi = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                PendingIntent.getForegroundService(context, 202, lockIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            } else {
                PendingIntent.getService(context, 202, lockIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            }
            val padPi = PendingIntent.getActivity(
                context, 203,
                Intent(context, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    putExtra("open_tab", "trackpad")
                },
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val openPi = PendingIntent.getActivity(
                context, 204,
                Intent(context, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                },
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )

            views.setOnClickPendingIntent(R.id.widget_title, openPi)
            views.setOnClickPendingIntent(R.id.widget_btn_wake, wakePi)
            views.setOnClickPendingIntent(R.id.widget_btn_lock, lockPi)
            views.setOnClickPendingIntent(R.id.widget_btn_pad, padPi)
            views.setOnClickPendingIntent(R.id.widget_btn_open, openPi)

            appWidgetManager.updateAppWidget(id, views)
        }
    }
}
