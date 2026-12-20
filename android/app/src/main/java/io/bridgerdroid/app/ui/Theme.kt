package io.bridgerdroid.app.ui

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext

private val LightColors = lightColorScheme(
    primary = Color(0xFF4F5DE8),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFDFE3FF),
    onPrimaryContainer = Color(0xFF151F6E),
    secondary = Color(0xFF0284C7),
    background = Color(0xFFF4F6FB),
    surface = Color(0xFFFFFFFF),
    surfaceVariant = Color(0xFFEBEEF7)
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF9AA5FF),
    onPrimary = Color(0xFF141D6B),
    primaryContainer = Color(0xFF28336B),
    onPrimaryContainer = Color(0xFFE0E5FF),
    secondary = Color(0xFF38BDF8),
    background = Color(0xFF0F131D),
    surface = Color(0xFF161C2A),
    surfaceVariant = Color(0xFF20283B)
)

@Composable
fun BridgerDroidTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val context = LocalContext.current
    val colors = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> DarkColors
        else -> LightColors
    }

    MaterialTheme(
        colorScheme = colors,
        content = content
    )
}
