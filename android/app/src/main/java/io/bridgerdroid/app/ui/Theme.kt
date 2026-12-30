package io.bridgerdroid.app.ui

import android.content.Context
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.Typography
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class ThemeSettings(
    val themeMode: String = "system",     // "system" | "light" | "dark" | "amoled"
    val accentPreset: String = "dynamic"  // "dynamic" | "indigo" | "emerald" | "rose" | "amber" | "ocean"
)

object ThemePrefs {
    private const val PREFS = "bridgerdroid_prefs"
    private const val KEY_MODE = "ui_theme_mode"
    private const val KEY_ACCENT = "ui_accent_preset"

    private val _state = MutableStateFlow(ThemeSettings())
    val state: StateFlow<ThemeSettings> = _state.asStateFlow()

    @Volatile private var initialized = false

    fun init(context: Context) {
        if (initialized) return
        initialized = true
        val p = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        _state.value = ThemeSettings(
            themeMode = p.getString(KEY_MODE, "system") ?: "system",
            accentPreset = p.getString(KEY_ACCENT, "dynamic") ?: "dynamic"
        )
    }

    fun setThemeMode(context: Context, mode: String) {
        val clean = when (mode) {
            "light", "dark", "amoled" -> mode
            else -> "system"
        }
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY_MODE, clean).apply()
        _state.value = _state.value.copy(themeMode = clean)
    }

    fun setAccentPreset(context: Context, preset: String) {
        val clean = when (preset) {
            "indigo", "emerald", "rose", "amber", "ocean" -> preset
            else -> "dynamic"
        }
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY_ACCENT, clean).apply()
        _state.value = _state.value.copy(accentPreset = clean)
    }
}

private val BridgerTypography = Typography(
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 22.sp,
        lineHeight = 28.sp,
        letterSpacing = (-0.3).sp
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.5.sp,
        lineHeight = 22.sp,
        letterSpacing = (-0.15).sp
    ),
    titleSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.5.sp,
        lineHeight = 20.sp
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 15.sp,
        lineHeight = 22.sp
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.8.sp,
        lineHeight = 20.sp
    ),
    bodySmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 12.5.sp,
        lineHeight = 18.sp
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 13.5.sp,
        lineHeight = 18.sp,
        letterSpacing = 0.sp
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        lineHeight = 16.sp
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 14.sp
    )
)

private fun accentTokens(preset: String, dark: Boolean): Triple<Color, Color, Color> = when (preset) {
    "emerald" -> if (dark) Triple(Color(0xFF6EE7B7), Color(0xFF064E3B), Color(0xFF0F3D30)) else Triple(Color(0xFF059669), Color(0xFFFFFFFF), Color(0xFFD1FAE5))
    "rose" -> if (dark) Triple(Color(0xFFFDA4AF), Color(0xFF5D1323), Color(0xFF4A1824)) else Triple(Color(0xFFE11D48), Color(0xFFFFFFFF), Color(0xFFFFE4E6))
    "amber" -> if (dark) Triple(Color(0xFFFCD34D), Color(0xFF4D3200), Color(0xFF3E2A08)) else Triple(Color(0xFFD97706), Color(0xFFFFFFFF), Color(0xFFFEF3C7))
    "ocean" -> if (dark) Triple(Color(0xFF7DD3FC), Color(0xFF0C4A6E), Color(0xFF103854)) else Triple(Color(0xFF0284C7), Color(0xFFFFFFFF), Color(0xFFE0F2FE))
    else -> if (dark) Triple(Color(0xFF9AA5FF), Color(0xFF141D6B), Color(0xFF28336B)) else Triple(Color(0xFF4F5DE8), Color(0xFFFFFFFF), Color(0xFFDFE3FF))
}

private fun presetLightColors(preset: String): ColorScheme {
    val (pri, onPri, priCont) = accentTokens(preset, dark = false)
    val onPriCont = when (preset) {
        "emerald" -> Color(0xFF022C22)
        "rose" -> Color(0xFF4C0519)
        "amber" -> Color(0xFF451A03)
        "ocean" -> Color(0xFF082F49)
        else -> Color(0xFF151F6E)
    }
    return lightColorScheme(
        primary = pri,
        onPrimary = onPri,
        primaryContainer = priCont,
        onPrimaryContainer = onPriCont,
        secondary = pri,
        background = Color(0xFFF4F6FB),
        surface = Color(0xFFFFFFFF),
        surfaceVariant = Color(0xFFEBEEF7),
        surfaceContainerLowest = Color(0xFFFFFFFF),
        surfaceContainerLow = Color(0xFFF8FAFE),
        surfaceContainer = Color(0xFFF1F4FA),
        surfaceContainerHigh = Color(0xFFE9EEF7),
        surfaceContainerHighest = Color(0xFFE1E7F3)
    )
}

private fun presetDarkColors(preset: String, amoled: Boolean): ColorScheme {
    val (pri, onPri, priCont) = accentTokens(preset, dark = true)
    return darkColorScheme(
        primary = pri,
        onPrimary = onPri,
        primaryContainer = priCont,
        onPrimaryContainer = Color(0xFFF1F5FF),
        secondary = pri,
        background = if (amoled) Color(0xFF000000) else Color(0xFF0F131D),
        surface = if (amoled) Color(0xFF000000) else Color(0xFF161C2A),
        surfaceVariant = if (amoled) Color(0xFF141418) else Color(0xFF20283B),
        surfaceContainerLowest = if (amoled) Color(0xFF000000) else Color(0xFF0A0D14),
        surfaceContainerLow = if (amoled) Color(0xFF0B0B0F) else Color(0xFF161B26),
        surfaceContainer = if (amoled) Color(0xFF121218) else Color(0xFF1B2130),
        surfaceContainerHigh = if (amoled) Color(0xFF1A1A22) else Color(0xFF22293B),
        surfaceContainerHighest = if (amoled) Color(0xFF23232D) else Color(0xFF2A3348)
    )
}

@Composable
fun BridgerDroidTheme(
    themeMode: String = "system",
    accentPreset: String = "dynamic",
    content: @Composable () -> Unit
) {
    val context = LocalContext.current
    val systemDark = isSystemInDarkTheme()
    val amoled = themeMode == "amoled"
    val darkTheme = when (themeMode) {
        "light" -> false
        "dark", "amoled" -> true
        else -> systemDark
    }
    val colors = when {
        accentPreset == "dynamic" && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            val base = if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
            if (amoled) {
                base.copy(
                    background = Color(0xFF000000),
                    surface = Color(0xFF000000),
                    surfaceVariant = Color(0xFF141418),
                    surfaceContainerLowest = Color(0xFF000000),
                    surfaceContainerLow = Color(0xFF0B0B0F),
                    surfaceContainer = Color(0xFF121218),
                    surfaceContainerHigh = Color(0xFF1A1A22),
                    surfaceContainerHighest = Color(0xFF23232D)
                )
            } else base
        }
        darkTheme -> presetDarkColors(if (accentPreset == "dynamic") "indigo" else accentPreset, amoled)
        else -> presetLightColors(if (accentPreset == "dynamic") "indigo" else accentPreset)
    }

    MaterialTheme(
        colorScheme = colors,
        typography = BridgerTypography,
        content = content
    )
}
