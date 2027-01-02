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
    val apkUrl: String = "",
    val checksumsUrl: String = "",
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
        val edition = if (BuildConfig.IS_FULL_EDITION) "full" else "standard"
        return "$COMMUNITY_HUB_URL/v1/check?platform=android&edition=$edition&v=${BuildConfig.VERSION_NAME}&ping=$ping&first=$first"
    }

    fun fullEditionInfo(version: String = BuildConfig.VERSION_NAME): AndroidUpdateInfo {
        val clean = version.removePrefix("v").ifBlank { BuildConfig.VERSION_NAME }
        return AndroidUpdateInfo(
            currentVersion = BuildConfig.VERSION_NAME,
            latestVersion = clean,
            updateAvailable = !BuildConfig.IS_FULL_EDITION,
            releaseUrl = "https://github.com/SenseGamein1/BridgerDroid/releases/tag/v$clean",
            apkUrl = "https://github.com/SenseGamein1/BridgerDroid/releases/download/v$clean/BridgerDroid-v$clean-full.apk",
            checksumsUrl = "https://github.com/SenseGamein1/BridgerDroid/releases/download/v$clean/SHA256SUMS.txt",
            notes = "Full Edition unlocks Notification Mirroring (incl. System & Termux), OTP Auto-Type, zero-button Auto-Clipboard, Calls/SMS, wireless Mirroring touch controls, and Termux hooks."
        )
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
            val edition = if (BuildConfig.IS_FULL_EDITION) "full" else "standard"
            val hubRes = fetchJson("$COMMUNITY_HUB_URL/v1/check?platform=android&edition=$edition&v=$current&ping=$pingFlag&first=$firstFlag")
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
        val notes = json.optString("body", "").take(500)
        // Pick the exact matching edition APK (Full vs Play-Protect-clean Standard)
        var apkUrl = if (BuildConfig.IS_FULL_EDITION) {
            json.optString("apk_url", "")
        } else {
            json.optString("apk_standard_url", "")
        }
        var checksumsUrl = json.optString("checksums_url", "")
        val assets = json.optJSONArray("assets")
        if (assets != null) {
            val wantSuffix = if (BuildConfig.IS_FULL_EDITION) "-full.apk" else "-standard.apk"
            for (i in 0 until assets.length()) {
                val a = assets.optJSONObject(i) ?: continue
                val name = a.optString("name", "")
                val dl = a.optString("browser_download_url", "")
                if (apkUrl.isBlank() && name.endsWith(wantSuffix)) apkUrl = dl
                if (apkUrl.isBlank() && BuildConfig.IS_FULL_EDITION && name == "app-release.apk") apkUrl = dl
                if (checksumsUrl.isBlank() && name.equals("SHA256SUMS.txt", ignoreCase = true)) checksumsUrl = dl
            }
        }
        if (apkUrl.isBlank() && tag.isNotBlank()) {
            val ed = if (BuildConfig.IS_FULL_EDITION) "full" else "standard"
            apkUrl = "https://github.com/SenseGamein1/BridgerDroid/releases/download/v$tag/BridgerDroid-v$tag-$ed.apk"
        }
        if (checksumsUrl.isBlank() && tag.isNotBlank()) {
            checksumsUrl = "https://github.com/SenseGamein1/BridgerDroid/releases/download/v$tag/SHA256SUMS.txt"
        }
        return AndroidUpdateInfo(
            currentVersion = current,
            latestVersion = tag,
            updateAvailable = tag.isNotBlank() && isNewer(tag, current),
            releaseUrl = html,
            apkUrl = apkUrl,
            checksumsUrl = checksumsUrl,
            notes = notes
        )
    }

    /**
     * Streams the matching edition APK directly inside BridgerDroid, strictly verifies SHA-256
     * against SHA256SUMS.txt when available, and hands it off to Android's native installer sheet.
     */
    suspend fun downloadAndVerifyApk(
        context: Context,
        info: AndroidUpdateInfo,
        onProgress: (Float, String) -> Unit
    ): Result<java.io.File> = withContext(Dispatchers.IO) {
        runCatching {
            val urlStr = info.apkUrl.trim()
            require(urlStr.startsWith("https://github.com/SenseGamein1/BridgerDroid/")) {
                "Refusing untrusted download URL"
            }
            val dir = java.io.File(context.cacheDir, "updates").apply { mkdirs() }
            // Clean previous APKs to keep storage light
            dir.listFiles()?.forEach { runCatching { it.delete() } }
            val fileName = urlStr.substringAfterLast('/').ifBlank { "BridgerDroid-update.apk" }
            val outFile = java.io.File(dir, fileName)

            onProgress(0f, "Connecting to GitHub Releases...")
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 10_000
                readTimeout = 20_000
                setRequestProperty("User-Agent", "BridgerDroid-Android/${BuildConfig.VERSION_NAME}")
            }
            check(conn.responseCode in 200..299) { "Download HTTP ${conn.responseCode}" }
            val total = conn.contentLengthLong
            var readTotal = 0L
            val buf = ByteArray(16 * 1024)
            conn.inputStream.use { input ->
                outFile.outputStream().use { out ->
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                        readTotal += n
                        val pct = if (total > 0L) (readTotal.toFloat() / total.toFloat()).coerceIn(0f, 1f) else 0f
                        val mbDone = "%.1f".format(readTotal / 1_048_576.0)
                        val mbTot = if (total > 0L) " / ${"%.1f".format(total / 1_048_576.0)} MB" else " MB"
                        onProgress(pct, "Downloading $mbDone$mbTot")
                    }
                }
            }

            // Fail closed: require valid HTTPS GitHub SHA256SUMS.txt + matching hash before allowing install!
            if (!info.checksumsUrl.startsWith("https://github.com/SenseGamein1/BridgerDroid/")) {
                runCatching { outFile.delete() }
                throw IllegalStateException("Missing verified SHA256SUMS.txt URL — deleted APK for safety.")
            }
            onProgress(1f, "Verifying SHA-256...")
            val sc = (URL(info.checksumsUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = true
                connectTimeout = 8000
                readTimeout = 8000
            }
            val sumsText = try {
                val code = sc.responseCode
                if (code !in 200..299) {
                    runCatching { outFile.delete() }
                    throw IllegalStateException("Could not fetch SHA256SUMS.txt (HTTP $code) — deleted APK for safety.")
                }
                val finalHost = sc.url?.host?.lowercase(Locale.US).orEmpty()
                if (sc.url?.protocol != "https" || (!finalHost.endsWith("github.com") && !finalHost.endsWith("githubusercontent.com"))) {
                    runCatching { outFile.delete() }
                    throw IllegalStateException("Unexpected checksum redirect host — deleted APK for safety.")
                }
                sc.inputStream.bufferedReader().use { it.readText() }
            } finally {
                runCatching { sc.disconnect() }
            }
            val expected = sumsText.lineSequence().firstNotNullOfOrNull { line ->
                val parts = line.trim().split(Regex("""\s+"""))
                if (parts.size >= 2 && parts[1].equals(fileName, ignoreCase = true)) parts[0].lowercase(Locale.US) else null
            } ?: run {
                runCatching { outFile.delete() }
                throw IllegalStateException("SHA-256 entry for $fileName missing — deleted APK for safety.")
            }
            val md = java.security.MessageDigest.getInstance("SHA-256")
            outFile.inputStream().use { ins ->
                while (true) {
                    val n = ins.read(buf)
                    if (n <= 0) break
                    md.update(buf, 0, n)
                }
            }
            val actual = md.digest().joinToString("") { "%02x".format(it) }
            if (!actual.equals(expected, ignoreCase = true)) {
                runCatching { outFile.delete() }
                throw IllegalStateException("SHA-256 mismatch — deleted file for safety!")
            }
            outFile
        }
    }

    fun launchApkInstaller(context: Context, apkFile: java.io.File): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val permIntent = android.content.Intent(
                android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                android.net.Uri.parse("package:${context.packageName}")
            ).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(permIntent) }
            return "Enable \"Allow from this source\", then tap Install Update again."
        }
        val uri = androidx.core.content.FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile
        )
        val installIntent = android.content.Intent(android.content.Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(installIntent)
        return "Opening installer..."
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
