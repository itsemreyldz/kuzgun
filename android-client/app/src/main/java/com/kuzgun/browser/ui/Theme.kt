package com.kuzgun.browser.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import com.kuzgun.browser.model.Theme

/** Liquid Obsidian palette. Accent / ghost / glass opacity come from the vault's Theme Studio settings. */
data class KzColors(
    val accent: Color = Color(0xFF00FFB4), // Quantum Mint
    val ghost: Color = Color(0xFFFF2A5F), // Laser Crimson
    val glassAlpha: Float = 0.72f,
) {
    val glass: Color get() = Color(18, 18, 22).copy(alpha = glassAlpha)
}

object Kz {
    val Black = Color(0xFF000000)
    val Line = Color(0x14FFFFFF) // rgba(255,255,255,0.08)
    val Ink = Color(0xFFF4F4F6)
    val InkDim = Color(0xFFA1A1AD) // 7.9:1 on black
    val Surface = Color(0xFF0B0B0E)
}

val LocalKz = compositionLocalOf { KzColors() }

fun parseHex(hex: String, fallback: Color): Color = try {
    Color(android.graphics.Color.parseColor(hex))
} catch (_: IllegalArgumentException) {
    fallback
}

fun Theme.toColors(): KzColors {
    val d = KzColors()
    return KzColors(parseHex(accent, d.accent), parseHex(ghostAccent, d.ghost), glassOpacity.coerceIn(0.3f, 0.95f))
}

@Composable
fun KuzgunTheme(colors: KzColors = KzColors(), content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalKz provides colors) {
        MaterialTheme(
            colorScheme = darkColorScheme(
                primary = colors.accent,
                onPrimary = Kz.Black,
                secondary = colors.accent,
                background = Kz.Black,
                onBackground = Kz.Ink,
                surface = Kz.Surface,
                onSurface = Kz.Ink,
                onSurfaceVariant = Kz.InkDim,
                error = colors.ghost,
                onError = Kz.Black,
                outline = Kz.Line,
            ),
            content = content,
        )
    }
}
