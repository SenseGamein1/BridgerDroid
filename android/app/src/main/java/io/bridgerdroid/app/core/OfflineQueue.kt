package io.bridgerdroid.app.core

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class QueuedDropItem(
    val id: String,
    val kind: String, // "text" | "url" | "uri"
    val value: String,
    val createdMs: Long
)

/**
 * Tiny persistent "Deliver When Home" queue.
 * Items shared to BridgerDroid while outside on mobile data auto-deliver the instant PC reconnects.
 */
object OfflineQueue {
    private const val FILE_NAME = "offline_queue.json"
    private const val MAX_ITEMS = 40

    @Synchronized
    fun enqueue(context: Context, kind: String, value: String) {
        if (value.isBlank()) return
        val items = list(context).toMutableList()
        if (items.any { it.kind == kind && it.value == value }) return
        items.add(
            QueuedDropItem(
                id = "${System.currentTimeMillis()}_${items.size}",
                kind = kind,
                value = value,
                createdMs = System.currentTimeMillis()
            )
        )
        while (items.size > MAX_ITEMS) items.removeAt(0)
        save(context, items)
        DiagnosticsLog.info("OfflineQueue", "Queued $kind for delivery when PC reconnects (${items.size} waiting)")
    }

    @Synchronized
    fun list(context: Context): List<QueuedDropItem> {
        val f = File(context.filesDir, FILE_NAME)
        if (!f.exists()) return emptyList()
        return runCatching {
            val arr = JSONArray(f.readText())
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    add(
                        QueuedDropItem(
                            id = o.optString("id"),
                            kind = o.optString("kind", "text"),
                            value = o.optString("value"),
                            createdMs = o.optLong("createdMs")
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    @Synchronized
    fun clear(context: Context) {
        val f = File(context.filesDir, FILE_NAME)
        if (f.exists()) f.delete()
    }

    private fun save(context: Context, items: List<QueuedDropItem>) {
        val arr = JSONArray()
        items.forEach {
            arr.put(
                JSONObject()
                    .put("id", it.id)
                    .put("kind", it.kind)
                    .put("value", it.value)
                    .put("createdMs", it.createdMs)
            )
        }
        runCatching { File(context.filesDir, FILE_NAME).writeText(arr.toString()) }
    }
}
