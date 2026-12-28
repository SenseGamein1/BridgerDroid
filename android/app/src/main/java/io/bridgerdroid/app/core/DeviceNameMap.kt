package io.bridgerdroid.app.core

import android.os.Build

/**
 * Tiny offline marketing-name resolver for common Android model codes (zero network calls).
 */
object DeviceNameMap {
    private val KNOWN = mapOf(
        "SM-E426B" to "Galaxy F42 5G",
        "SM-S918B" to "Galaxy S23 Ultra",
        "SM-S928B" to "Galaxy S24 Ultra",
        "SM-S921B" to "Galaxy S24",
        "SM-S911B" to "Galaxy S23",
        "SM-A546B" to "Galaxy A54 5G",
        "SM-A556B" to "Galaxy A55 5G",
        "SM-A346B" to "Galaxy A34 5G",
        "SM-M346B" to "Galaxy M34 5G",
        "SM-F946B" to "Galaxy Z Fold5",
        "SM-F731B" to "Galaxy Z Flip5",
        "CPH2449" to "OnePlus 11",
        "CPH2573" to "OnePlus 12",
        "NE2215" to "OnePlus 10 Pro",
    )

    fun friendlyModel(raw: String = Build.MODEL, manufacturer: String = Build.MANUFACTURER): String {
        KNOWN[raw.uppercase()]?.let { return it }
        if (raw.startsWith("Pixel", ignoreCase = true)) return raw
        val cleanMfg = manufacturer.replaceFirstChar { it.uppercase() }
        return if (raw.startsWith(cleanMfg, ignoreCase = true)) raw else "$cleanMfg $raw".trim()
    }
}
