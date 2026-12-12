package io.github.matt4401.area.ui.theme

import android.app.Activity
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import android.content.Context
import androidx.annotation.ColorRes
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext

private val DarkColorScheme = darkColorScheme(
    primary = Purple80,
    secondary = PurpleGrey80,
    tertiary = Pink80
)

private val LightColorScheme = lightColorScheme(
    primary = Purple40,
    secondary = PurpleGrey40,
    tertiary = Pink40

    /* Other default colors to override
    background = Color(0xFFFFFBFE),
    surface = Color(0xFFFFFBFE),
    onPrimary = Color.White,
    onSecondary = Color.White,
    onTertiary = Color.White,
    onBackground = Color(0xFF1C1B1F),
    onSurface = Color(0xFF1C1B1F),
    */
)

@Composable
fun AREATheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    // Dynamic color is available on Android 12+
    dynamicColor: Boolean = true,
    content: @Composable () -> Unit
) {
    val colorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            val context = LocalContext.current
            paletteColorScheme(context, darkTheme)
        }

        darkTheme -> DarkColorScheme
        else -> LightColorScheme
    }

    MaterialTheme(
        colorScheme = colorScheme,
        typography = Typography,
        content = content
    )
}

/**
 * Material You scheme built from the system tonal palettes (`system_accent1..3`, `system_neutral1..2`).
 * `dynamicDarkColorScheme`/`dynamicLightColorScheme` read newer colour roles that some OEMs (Samsung)
 * leave at the stock blue, so they ignore the user's palette. The palettes are what every OEM overrides.
 * Error roles and anything not derived from a palette stay on the library's scheme.
 */
private fun paletteColorScheme(context: Context, dark: Boolean): ColorScheme {
    fun c(name: String): Color {
        @ColorRes val id = context.resources.getIdentifier("system_$name", "color", "android")
        return Color(context.getColor(id))
    }
    val base = if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
    return if (dark) {
        val surface = c("neutral1_900")
        val step = c("neutral1_800")
        base.copy(
            primary = c("accent1_200"), onPrimary = c("accent1_800"),
            primaryContainer = c("accent1_700"), onPrimaryContainer = c("accent1_100"), inversePrimary = c("accent1_600"),
            secondary = c("accent2_200"), onSecondary = c("accent2_800"),
            secondaryContainer = c("accent2_700"), onSecondaryContainer = c("accent2_100"),
            tertiary = c("accent3_200"), onTertiary = c("accent3_800"),
            tertiaryContainer = c("accent3_700"), onTertiaryContainer = c("accent3_100"),
            background = surface, onBackground = c("neutral1_100"),
            surface = surface, onSurface = c("neutral1_100"), surfaceTint = c("accent1_200"),
            surfaceVariant = c("neutral2_700"), onSurfaceVariant = c("neutral2_200"),
            inverseSurface = c("neutral1_100"), inverseOnSurface = step,
            outline = c("neutral2_400"), outlineVariant = c("neutral2_700"),
            surfaceDim = surface, surfaceBright = c("neutral1_700"),
            surfaceContainerLowest = lerp(surface, c("neutral1_1000"), 0.4f),
            surfaceContainerLow = lerp(surface, step, 0.3f),
            surfaceContainer = lerp(surface, step, 0.6f),
            surfaceContainerHigh = lerp(surface, step, 0.9f),
            surfaceContainerHighest = lerp(step, c("neutral1_700"), 0.5f),
        )
    } else {
        val surface = c("neutral1_10")
        base.copy(
            primary = c("accent1_600"), onPrimary = c("accent1_0"),
            primaryContainer = c("accent1_100"), onPrimaryContainer = c("accent1_900"), inversePrimary = c("accent1_200"),
            secondary = c("accent2_600"), onSecondary = c("accent2_0"),
            secondaryContainer = c("accent2_100"), onSecondaryContainer = c("accent2_900"),
            tertiary = c("accent3_600"), onTertiary = c("accent3_0"),
            tertiaryContainer = c("accent3_100"), onTertiaryContainer = c("accent3_900"),
            background = surface, onBackground = c("neutral1_900"),
            surface = surface, onSurface = c("neutral1_900"), surfaceTint = c("accent1_600"),
            surfaceVariant = c("neutral2_100"), onSurfaceVariant = c("neutral2_700"),
            inverseSurface = c("neutral1_800"), inverseOnSurface = c("neutral1_50"),
            outline = c("neutral2_500"), outlineVariant = c("neutral2_200"),
            surfaceDim = c("neutral1_200"), surfaceBright = surface,
            surfaceContainerLowest = c("neutral1_0"),
            surfaceContainerLow = lerp(surface, c("neutral1_50"), 0.5f),
            surfaceContainer = lerp(surface, c("neutral1_50"), 0.9f),
            surfaceContainerHigh = lerp(c("neutral1_50"), c("neutral1_100"), 0.35f),
            surfaceContainerHighest = lerp(c("neutral1_50"), c("neutral1_100"), 0.8f),
        )
    }
}
