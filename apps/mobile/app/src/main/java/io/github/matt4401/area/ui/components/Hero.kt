package io.github.matt4401.area.ui.components

import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.animation.core.spring
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints
import kotlin.math.roundToInt
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import kotlinx.coroutines.delay
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.os.LocaleListCompat
import io.github.matt4401.area.R

/**
 * Replays a springy fade-and-rise on [content] whenever the app language changes. The activity
 * handles the locale change itself (no recreation), so this is what makes the switch feel intentional.
 */
@Composable
fun Modifier.languageSwap(): Modifier {
    val language = LocalConfiguration.current.locales[0].language
    val progress = remember { Animatable(1f) }
    var shown by remember { mutableStateOf(language) }
    LaunchedEffect(language) {
        if (language != shown) {
            shown = language
            progress.snapTo(0f)
            progress.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy, stiffness = Spring.StiffnessLow))
        }
    }
    val rise = with(LocalDensity.current) { 20.dp.toPx() }
    return graphicsLayer {
        val v = progress.value
        alpha = v.coerceIn(0f, 1f)
        translationY = (1f - v) * rise
    }
}

/** True when the screen is split in two panes: the form has room to keep its cards while the keyboard is open. */
val LocalTwoPane = compositionLocalOf { false }

private val ContentMaxWidth = 480.dp
/** Window width from which the screen splits in two panes (Material/Samsung "medium" window class). */
private val TwoPaneMinWidth = 600.dp
private val HeroHeight = 380.dp
private val CompactHeroHeight = 196.dp

/**
 * Shared frame of the server screens: a coloured hero with the headline, then a rounded sheet.
 * The hero shrinks while the keyboard is open so the form stays visible.
 * [sheetTop] holds the content, [sheetBottom] the actions pinned to the bottom edge.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HeroScaffold(
    headline: String,
    modifier: Modifier = Modifier,
    eyebrow: String? = null,
    blobColor: Color = MaterialTheme.colorScheme.primaryContainer,
    topStart: @Composable () -> Unit = { LanguageToggle() },
    sheetTop: @Composable ColumnScope.(compact: Boolean) -> Unit,
    sheetBottom: @Composable ColumnScope.(compact: Boolean) -> Unit,
) {
    // Follow where the keyboard is heading, not where it is: isImeVisible only flips once the hide animation ends.
    val density = LocalDensity.current
    val compact = WindowInsets.imeAnimationTarget.getBottom(density) > 0
    // Window width, not screen width, so split-screen and the unfolded inner display are both right.
    val wide = with(density) { LocalWindowInfo.current.containerSize.width.toDp() } >= TwoPaneMinWidth
    val blobShape = remember { CookieShape(lobes = 12) }
    // The hero pane is full height when split in two, so it never needs to shrink for the keyboard.
    val shrinkHero = compact && !wide
    val blobScale = animateFloatAsState(if (shrinkHero) 230f / 260f else 1f, label = "blob")
    val titleScale = animateFloatAsState(if (shrinkHero && eyebrow == null) 28f / 42f else 1f, label = "title")

    val hero: @Composable (Modifier) -> Unit = { heroModifier ->
        Box(heroModifier) {
            // Fixed size, scaled on the GPU: resizing it would rebuild the shape path every frame.
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .offset(x = 70.dp, y = (-70).dp)
                    .size(260.dp)
                    .graphicsLayer {
                        scaleX = blobScale.value; scaleY = blobScale.value
                        transformOrigin = TransformOrigin(0.5f, 0.5f)
                    }
                    .background(blobColor, blobShape),
            )
            // Pinned to the window's corner on every size, as system apps do with their back button.
            Box(Modifier.statusBarsPadding().padding(start = 24.dp, end = 24.dp, top = 8.dp)) { topStart() }
            // Beside the form the headline sits mid-height, level with the content, instead of far below it.
            Column(
                Modifier
                    .align(if (wide) Alignment.CenterStart else Alignment.BottomStart)
                    .padding(start = 24.dp, end = 24.dp, bottom = if (wide) 0.dp else 24.dp)
                    .widthIn(max = 310.dp),
            ) {
                if (eyebrow != null) {
                    Text(
                        eyebrow,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = 1.sp,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.padding(bottom = 10.dp),
                    )
                }
                // The headline slides up and fades into the next one rather than swapping instantly.
                AnimatedContent(
                    targetState = headline,
                    transitionSpec = {
                        (fadeIn(tween(260, delayMillis = 90)) + slideInVertically(tween(320, easing = FastOutSlowInEasing)) { it / 3 }) togetherWith
                            (fadeOut(tween(90)) + slideOutVertically(tween(200)) { -it / 4 })
                    },
                    label = "headline",
                ) { text ->
                    // One fixed size scaled on the GPU, so the shrink follows the keyboard smoothly.
                    Text(
                        text,
                        modifier = Modifier
                            .graphicsLayer {
                                scaleX = titleScale.value
                                scaleY = titleScale.value
                                transformOrigin = TransformOrigin(0f, 1f)
                            }
                            .languageSwap()
                            .semantics { heading() },
                        color = MaterialTheme.colorScheme.onSurface,
                        fontWeight = FontWeight.Bold,
                        fontSize = if (eyebrow != null) 36.sp else 42.sp,
                        lineHeight = if (eyebrow != null) 40.sp else 46.sp,
                        letterSpacing = (-0.4).sp,
                    )
                }
            }
        }
    }

    val form: @Composable (Modifier, Shape, Modifier) -> Unit = { paneModifier, shape, insets ->
        Box(
            paneModifier
                .clip(shape)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh),
            contentAlignment = Alignment.TopCenter,
        ) {
            Column(
                insets
                    .widthIn(max = ContentMaxWidth)
                    .fillMaxSize()
                    .padding(start = 24.dp, end = 24.dp, top = 28.dp, bottom = if (compact) 16.dp else 24.dp),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(Modifier.languageSwap()) { sheetTop(compact) }
                // The top padding is the minimum gap when the keyboard leaves no spare room.
                Column(Modifier.padding(top = 16.dp).languageSwap()) { sheetBottom(compact) }
            }
        }
    }

    CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onSurface, LocalTwoPane provides wide) {
        Box(modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface).imePadding()) {
            if (wide) {
                // Two equal panes (Samsung's 50:50 for foldables): the hero on the left, the form on the right.
                Row(Modifier.fillMaxSize()) {
                    hero(Modifier.weight(1f).fillMaxHeight())
                    form(
                        Modifier.weight(1f).fillMaxHeight(),
                        RoundedCornerShape(topStart = 40.dp, bottomStart = 40.dp),
                        Modifier.statusBarsPadding().navigationBarsPadding(),
                    )
                }
            } else {
                // No BoxWithConstraints: subcomposition made every screen swap expensive.
                val heroMax = animateDpAsState(if (compact) CompactHeroHeight else HeroHeight, label = "hero")
                Column(Modifier.fillMaxSize()) {
                    hero(
                        Modifier.layout { measurable, constraints ->
                            // 45% of the screen, capped; reading the animated cap here only re-runs layout.
                            val height = minOf((constraints.maxHeight * 0.45f).roundToInt(), heroMax.value.roundToPx())
                            val placeable = measurable.measure(Constraints.fixed(constraints.maxWidth, height))
                            layout(constraints.maxWidth, height) { placeable.place(0, 0) }
                        },
                    )
                    form(
                        Modifier.weight(1f).fillMaxWidth(),
                        RoundedCornerShape(topStart = 40.dp, topEnd = 40.dp),
                        Modifier.navigationBarsPadding(),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun LanguageToggle(modifier: Modifier = Modifier) {
    val current = LocalConfiguration.current.locales[0].language
    val groupLabel = stringResource(R.string.lang_group)
    Row(
        modifier.selectableGroup().semantics { contentDescription = groupLabel },
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        LanguageOption("en", R.string.lang_en_short, R.string.lang_en_name, current == "en" || current != "fr",
            RoundedCornerShape(24.dp, 6.dp, 6.dp, 24.dp))
        LanguageOption("fr", R.string.lang_fr_short, R.string.lang_fr_name, current == "fr",
            RoundedCornerShape(6.dp, 24.dp, 24.dp, 6.dp))
    }
}

@Composable
private fun LanguageOption(tag: String, shortRes: Int, nameRes: Int, selected: Boolean, shape: RoundedCornerShape) {
    val name = stringResource(nameRes)
    val scheme = MaterialTheme.colorScheme
    Box(
        Modifier
            .height(48.dp)
            .clip(shape)
            .background(animateColorAsState(if (selected) scheme.primary else scheme.secondaryContainer, spring(stiffness = Spring.StiffnessMediumLow), label = "lang").value)
            .selectable(selected = selected, role = Role.RadioButton) {
                AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(tag))
            }
            .semantics { contentDescription = name }
            .padding(horizontal = 18.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            stringResource(shortRes),
            Modifier.clearAndSetSemantics { },
            color = animateColorAsState(if (selected) scheme.onPrimary else scheme.onSecondaryContainer, spring(stiffness = Spring.StiffnessMediumLow), label = "langText").value,
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
        )
    }
}
