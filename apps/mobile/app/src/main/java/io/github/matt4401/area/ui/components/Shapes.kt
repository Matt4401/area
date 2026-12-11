package io.github.matt4401.area.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** A circle with [lobes] soft bumps, the scalloped badge shape of the mock. */
class CookieShape(private val lobes: Int, private val amplitude: Float = 0.045f) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val path = Path()
        val steps = 120
        val radius = size.minDimension / 2f / (1f + amplitude)
        for (i in 0..steps) {
            val angle = 2.0 * PI * i / steps
            val r = radius * (1f + amplitude * cos(lobes * angle).toFloat())
            val x = size.width / 2f + r * cos(angle).toFloat()
            val y = size.height / 2f + r * sin(angle).toFloat()
            if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        path.close()
        return Outline.Generic(path)
    }
}

/** Determinate progress drawn as a wave up to [progress] and a flat track after it. */
@Composable
fun WavyProgress(progress: Float, color: Color, trackColor: Color, modifier: Modifier = Modifier) {
    // Both values are read in the draw block only, so animating them never recomposes.
    val shown = animateFloatAsState(progress.coerceIn(0f, 1f), tween(650, easing = FastOutSlowInEasing), label = "progress")
    val phase = rememberInfiniteTransition(label = "wave").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1100, easing = LinearEasing)),
        label = "phase",
    )
    Canvas(modifier.fillMaxWidth().height(14.dp)) {
        val strokeWidth = 4.dp.toPx()
        val mid = size.height / 2f
        val end = size.width * shown.value
        drawLine(trackColor, Offset(end, mid), Offset(size.width, mid), strokeWidth, StrokeCap.Round)
        val wave = Path()
        val amplitude = 3.dp.toPx()
        val period = 24.dp.toPx()
        var x = 0f
        wave.moveTo(0f, mid)
        while (x < end) {
            x = (x + 1f).coerceAtMost(end)
            // The wave travels with the fill; it flattens over the first period so the start stays anchored.
            val grow = (x / period).coerceAtMost(1f)
            wave.lineTo(x, mid - amplitude * grow * sin(2f * PI.toFloat() * (x / period - phase.value)))
            if (x >= end) break
        }
        drawPath(wave, color, style = Stroke(strokeWidth, cap = StrokeCap.Round))
    }
}
