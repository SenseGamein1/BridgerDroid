package io.birdgerdroid.app.core

import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

data class LogEntry(
    val id: Long,
    val timestamp: String,
    val level: String,
    val component: String,
    val message: String
)

object DiagnosticsLog {
    private const val TAG = "BirdgerDroid"
    private const val MAX_ENTRIES = 300
    private val seq = AtomicLong(1L)
    private val timeFmt = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)

    private val _entries = MutableStateFlow<List<LogEntry>>(emptyList())
    val entries: StateFlow<List<LogEntry>> = _entries.asStateFlow()

    @Synchronized
    fun log(level: String, component: String, message: String) {
        when (level) {
            "ERROR" -> Log.e(TAG, "[$component] $message")
            "WARN" -> Log.w(TAG, "[$component] $message")
            else -> Log.i(TAG, "[$component] $message")
        }
        val entry = LogEntry(
            id = seq.getAndIncrement(),
            timestamp = timeFmt.format(Date()),
            level = level,
            component = component,
            message = message
        )
        val current = _entries.value
        val next = if (current.size >= MAX_ENTRIES) {
            current.drop(1) + entry
        } else {
            current + entry
        }
        _entries.value = next
    }

    fun info(component: String, message: String) = log("INFO", component, message)
    fun warn(component: String, message: String) = log("WARN", component, message)
    fun error(component: String, message: String) = log("ERROR", component, message)

    @Synchronized
    fun clear() {
        _entries.value = emptyList()
    }
}
