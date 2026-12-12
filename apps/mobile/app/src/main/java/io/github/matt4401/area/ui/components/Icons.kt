package io.github.matt4401.area.ui.components

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

private const val CIRCLE = "M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"

private fun strokeIcon(name: String, vararg paths: String): ImageVector =
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).apply {
        for (path in paths) {
            addPath(
                pathData = PathParser().parsePathString(path).toNodes(),
                stroke = SolidColor(Color.Black),
                strokeLineWidth = 2f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            )
        }
    }.build()

/** Stroke icons drawn like the mock; the core icon set has no link or sign-out glyph. */
object AreaIcons {
    val Link = strokeIcon(
        "Link",
        "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
    )
    val Check = strokeIcon("Check", "M5 12.5l4.5 4.5L19 7")
    val Retry = strokeIcon("Retry", "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8", "M21 3v5h-5")
    val ErrorCircle = strokeIcon("ErrorCircle", CIRCLE, "M12 7.5v5.5M12 16.5h.01")
    val InfoCircle = strokeIcon("InfoCircle", CIRCLE, "M12 11v5M12 8h.01")
    val SignOut = strokeIcon("SignOut", "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9")
}
