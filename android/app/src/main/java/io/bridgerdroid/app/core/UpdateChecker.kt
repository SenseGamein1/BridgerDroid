package io.bridgerdroid.app.core

import io.bridgerdroid.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class AndroidUpdateInfo(
    val currentVersion: String = BuildConfig.VERSION_NAME,
    val latestVersion: String = "",
    val updateAvailable: Boolean = false,
    val releaseUrl: String = "https://github.com/SenseGamein1/BridgerDroid/releases/latest",
    val notes: String = "",
    val error: String? = null
)

object UpdateChecker {
    suspend fun checkLatest(): AndroidUpdateInfo = withContext(Dispatchers.IO) {
        val current = BuildConfig.VERSION_NAME
        val fallbackUrl = "https://github.com/SenseGamein1/BridgerDroid/releases/latest"
        runCatching {
            val conn = (URL("https://api.github.com/repos/SenseGamein1/BridgerDroid/releases/latest")
                .openConnection() as HttpURLConnection).apply {
                connectTimeout = 6000
                readTimeout = 6000
                setRequestProperty("User-Agent", "BridgerDroid-Android")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                return@withContext AndroidUpdateInfo(error = "HTTP $code")
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)
            val tag = json.optString("tag_name", "").removePrefix("v")
            val html = json.optString("html_url", fallbackUrl)
            val notes = json.optString("body", "").take(400)
            AndroidUpdateInfo(
                currentVersion = current,
                latestVersion = tag,
                updateAvailable = tag.isNotBlank() && isNewer(tag, current),
                releaseUrl = html,
                notes = notes
            )
        }.getOrElse { err ->
            AndroidUpdateInfo(error = err.message ?: "Offline or unreachable")
        }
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
