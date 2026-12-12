// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

/** Kolory z logo – te same co na komputerze i na TV. */
object Wmv {
    val bg = Color(0xFF0A0F1B)
    val navy = Color(0xFF111827)
    val navy2 = Color(0xFF182234)
    val navy3 = Color(0xFF253248)
    val cyan = Color(0xFF00F5FF)
    val blue = Color(0xFF1C86FF)
    val violet = Color(0xFF7C4DFF)
    val magenta = Color(0xFFC837AB)
    val pink = Color(0xFFFF2A7A)
    val orange = Color(0xFFFF7A29)
    val text = Color(0xFFEEF2FB)
    val muted = Color(0xFF95A1BB)

    val grad = Brush.horizontalGradient(listOf(cyan, blue, violet, magenta, pink, orange))
    val gradSoft = Brush.horizontalGradient(listOf(blue, violet, magenta))
    val bar = Brush.horizontalGradient(listOf(cyan, violet, pink))
    val background = Brush.verticalGradient(listOf(navy2, bg, bg))
}

@Composable
fun WmvTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Wmv.violet,
            onPrimary = Color.White,
            primaryContainer = Wmv.violet,
            onPrimaryContainer = Color.White,
            secondary = Wmv.cyan,
            secondaryContainer = Wmv.violet.copy(alpha = .35f),
            onSecondaryContainer = Color.White,
            background = Wmv.bg,
            onBackground = Wmv.text,
            surface = Wmv.navy,
            onSurface = Wmv.text,
            surfaceVariant = Wmv.navy3,
            onSurfaceVariant = Wmv.muted,
            surfaceContainer = Wmv.navy2,
            surfaceContainerHigh = Wmv.navy3,
            surfaceContainerHighest = Wmv.navy3,
            outline = Wmv.navy3,
            outlineVariant = Wmv.navy3,
        ),
        content = content,
    )
}
