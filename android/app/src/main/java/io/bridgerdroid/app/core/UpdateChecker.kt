package io.bridgerdroid.app.core

import android.content.Context
import android.os.Build
import io.bridgerdroid.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

data class AndroidUpdateInfo(
    val currentVersion: String = BuildConfig.VERSION_NAME,
    val latestVersion: String = "",
    val updateAvailable: Boolean = false,
    val releaseUrl: String = "https://github.com/SenseGamein1/BridgerDroid/releases/latest",
    val notes: String = "",
    val error: String? = null
)

object UpdateChecker {
    const val COMMUNITY_HUB_URL = "https://bridgerbase.sensegamein.workers.dev"
    private const val PREFS_NAME = "bridgerdroid_prefs"
    private const val GITHUB_LATEST_API = "https://api.github.com/repos/SenseGamein1/BridgerDroid/releases/latest"
    private const val GITHUB_FALLBACK_URL = "https://github.com/SenseGamein1/BridgerDroid/releases/latest"

    private fun todayUtc(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date())
    }

    fun previewCheckUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val autoCheck = prefs.getBoolean("auto_update_check", true)
        val telemetryOn = prefs.getBoolean("telemetry_checkin_enabled", true)
        if (!autoCheck) return "Disabled — 0 bytes sent"
        if (!telemetryOn) return GITHUB_LATEST_API
        val today = todayUtc()
        val ping = if (prefs.getString("last_checkin_day", "") != today) 1 else 0
        val first = if (!prefs.getBoolean("first_checkin_done", false)) 1 else 0
        return "$COMMUNITY_HUB_URL/v1/check?platform=android&v=${BuildConfig.VERSION_NAME}&ping=$ping&first=$first"
    }

    suspend fun checkLatest(context: Context? = null, force: Boolean = false): AndroidUpdateInfo = withContext(Dispatchers.IO) {
        val current = BuildConfig.VERSION_NAME
        val prefs = context?.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val autoCheck = prefs?.getBoolean("auto_update_check", true) ?: true
        val telemetryOn = prefs?.getBoolean("telemetry_checkin_enabled", true) ?: false
        if (!force && !autoCheck) {
            return@withContext AndroidUpdateInfo(currentVersion = current)
        }

        // Primary: BridgerBase cached check (optional zero-PII daily count when toggle ON)
        if (prefs != null && telemetryOn) {
            val today = todayUtc()
            val shouldPing = prefs.getString("last_checkin_day", "") != today
            val isFirst = !prefs.getBoolean("first_checkin_done", false)
            val pingFlag = if (shouldPing) 1 else 0
            val firstFlag = if (shouldPing && isFirst) 1 else 0
            val hubRes = fetchJson("$COMMUNITY_HUB_URL/v1/check?platform=android&v=$current&ping=$pingFlag&first=$firstFlag")
            if (hubRes != null) {
                if (shouldPing) {
                    prefs.edit()
                        .putString("last_checkin_day", today)
                        .putBoolean("first_checkin_done", true)
                        .apply()
                }
                // If BridgerBase signals degraded fallback, transparently cross-check GitHub API
                if (!hubRes.optBoolean("degraded", false)) {
                    return@withContext parseRelease(hubRes, current)
                }
            }
        }

        // Self-healing fallback: direct GitHub Releases API (zero analytics sent!)
        val ghRes = fetchJson(GITHUB_LATEST_API)
        if (ghRes != null) {
            return@withContext parseRelease(ghRes, current)
        }
        AndroidUpdateInfo(currentVersion = current, error = "Offline or unreachable")
    }

    private fun fetchJson(url: String): JSONObject? = runCatching {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 6000
            readTimeout = 6000
            setRequestProperty("User-Agent", "BridgerDroid-Android/${BuildConfig.VERSION_NAME}")
        }
        if (conn.responseCode !in 200..299) return@runCatching null
        val body = conn.inputStream.bufferedReader().use { it.readText() }
        JSONObject(body)
    }.getOrNull()

    private fun parseRelease(json: JSONObject, current: String): AndroidUpdateInfo {
        val tag = json.optString("tag_name", "").removePrefix("v")
        val html = json.optString("html_url", GITHUB_FALLBACK_URL)
        val notes = json.optString("body", "").take(400)
        return AndroidUpdateInfo(
            currentVersion = current,
            latestVersion = tag,
            updateAvailable = tag.isNotBlank() && isNewer(tag, current),
            releaseUrl = html,
            notes = notes
        )
    }

    suspend fun submitFeedback(
        context: Context,
        category: String,
        message: String,
        contact: String = "",
        crashLog: String = ""
    ): Result<Int> = withContext(Dispatchers.IO) {
        runCatching {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val tok = prefs.getString("hub_anon_token", null) ?: UUID.randomUUID().toString().also {
                prefs.edit().putString("hub_anon_token", it).apply()
            }
            val safeCrash = redactReport(crashLog).take(20000)
            val payload = JSONObject().apply {
                put("category", category.lowercase(Locale.US))
                put("message", message.trim().take(12000))
                put("device_model", "${Build.MANUFACTURER} ${Build.MODEL}".take(100))
                put("android_ver", "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})".take(48))
                put("windows_ver", "")
                put("contact", contact.trim().take(200))
                put("crash_log", safeCrash)
                put("source", "android")
            }
            val conn = (URL("$COMMUNITY_HUB_URL/v1/feedback").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("X-Session-Token", tok)
                setRequestProperty("User-Agent", "BridgerDroid-Android/${BuildConfig.VERSION_NAME}")
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (code !in 200..299) {
                val err = runCatching { JSONObject(text).optString("error") }.getOrNull().orEmpty()
                throw IllegalStateException(err.ifBlank { "HTTP $code" })
            }
            JSONObject(text).optInt("id", 0)
        }
    }

    private fun redactReport(raw: String): String {
        if (raw.isBlank()) return ""
        return raw
            .replace(Regex("""\b\d{1,3}(?:\.\d{1,3}){3}\b"""), "[redacted-ip]")
            .replace(Regex("""(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}"""), "[redacted-mac]")
            .replace(Regex("""Bearer\s+\S+""", RegexOption.IGNORE_CASE), "Bearer [redacted]")
    }

    private fun isNewer(latest: String, current: String): Boolean {
        val a = latest.split(".").map { it.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
        val b = current.split(".").map { it.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
        for (i in 0 until 3) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av != bv) return av > bv
        }
        return false
    }
}
