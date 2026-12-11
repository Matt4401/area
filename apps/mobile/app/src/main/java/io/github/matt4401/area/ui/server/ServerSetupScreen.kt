package io.github.matt4401.area.ui.server

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.animation.core.Animatable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.graphicsLayer
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.matt4401.area.R
import io.github.matt4401.area.server.SavedServer
import io.github.matt4401.area.ui.components.AreaIcons
import io.github.matt4401.area.ui.components.CookieShape
import io.github.matt4401.area.ui.components.WavyProgress
import io.github.matt4401.area.ui.components.HeroScaffold
import io.github.matt4401.area.ui.components.LocalTwoPane
import io.github.matt4401.area.ui.components.LinkButton
import io.github.matt4401.area.ui.components.MessageCard
import io.github.matt4401.area.ui.components.PrimaryButton
import io.github.matt4401.area.ui.components.ServerField
import io.github.matt4401.area.ui.components.TonalButton
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward

/** First launch: ask for the address, check it, save it, then continue to sign-in. */
@Composable
fun ServerSetupScreen(viewModel: ServerSetupViewModel, onContinue: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    ServerSetupContent(
        state, viewModel::onInput, viewModel::submit, viewModel::cancel, viewModel::editAgain, onContinue,
    )
}

@Composable
fun ServerSetupContent(
    state: ServerSetupState,
    onInput: (String) -> Unit,
    onSubmit: () -> Unit,
    onCancel: () -> Unit,
    onEditAgain: () -> Unit,
    onContinue: () -> Unit,
) {
    var help by rememberSaveable { mutableStateOf(false) }
    val connected = state.connected
    val failure = state.error?.takeIf { it.isNetwork }
    val headline = when {
        connected != null -> R.string.setup_title_connected
        state.checking -> R.string.setup_title_checking
        state.error == ServerError.Unreachable -> R.string.setup_title_unreachable
        state.error == ServerError.NotArea -> R.string.setup_title_not_area
        else -> R.string.setup_title_empty
    }
    HeroScaffold(
        headline = stringResource(headline),
        sheetTop = { compact ->
            MorphSwap(state) { state ->
                val connected = state.connected
                val failure = state.error?.takeIf { it.isNetwork }
                Column {
                if (connected != null) {
                    ConnectedCard(connected)
                    Text(
                        stringResource(R.string.connected_note),
                        Modifier.padding(start = 8.dp, end = 8.dp, top = 20.dp),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    if (!compact && !state.checking && state.error == null) {
                        Text(
                            stringResource(R.string.setup_intro),
                            Modifier.padding(bottom = 24.dp),
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    ServerField(
                        value = state.input,
                        onValueChange = onInput,
                        label = stringResource(R.string.setup_label),
                        helper = stringResource(if (state.checking) R.string.setup_locked else R.string.setup_example),
                        placeholder = stringResource(R.string.setup_placeholder),
                        error = state.error?.let { stringResource(it.messageRes()) },
                        locked = state.checking,
                        onGo = onSubmit,
                    )
                    val step = state.step
                    if (step != null) {
                        CheckProgress(step, host = state.input.trim().substringAfter("://").trimEnd('/'))
                    } else if (failure != null && !(compact && LocalTwoPane.current)) {
                        MessageCard(
                            stringResource(R.string.error_card),
                            AreaIcons.ErrorCircle,
                            MaterialTheme.colorScheme.errorContainer,
                            MaterialTheme.colorScheme.onErrorContainer,
                            Modifier.padding(top = 16.dp),
                            live = true,
                        )
                    }
                }
                }
            }
        },
        sheetBottom = { compact ->
            MorphSwap(state) { state ->
                val connected = state.connected
                val failure = state.error?.takeIf { it.isNetwork }
                Column {
                when {
                    connected != null -> {
                        PrimaryButton(stringResource(R.string.connected_continue), onContinue, icon = Icons.AutoMirrored.Filled.ArrowForward)
                        LinkButton(stringResource(R.string.connected_other), onClick = onEditAgain)
                    }
                    state.checking -> TonalButton(stringResource(R.string.cancel), onCancel, Modifier.fillMaxWidth())
                    else -> {
                        if (failure != null) {
                            PrimaryButton(stringResource(R.string.setup_retry), onSubmit, icon = AreaIcons.Retry)
                        } else {
                            PrimaryButton(
                                stringResource(R.string.setup_submit), onSubmit,
                                icon = Icons.AutoMirrored.Filled.ArrowForward, enabled = state.canSubmit,
                            )
                        }
                        if (!compact) LinkButton(stringResource(R.string.setup_help_link)) { help = true }
                    }
                }
                }
            }
        },
    )
    if (help) HelpDialog { help = false }
}

@Composable
private fun ConnectedCard(server: SavedServer) {
    val cardDescription = stringResource(R.string.connected_card)
    Surface(
        Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = cardDescription },
        shape = RoundedCornerShape(32.dp),
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Row(Modifier.padding(20.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            // The badge pops in once the card has settled, the check lands just after it.
            val pop = remember { Animatable(0f) }
            val tick = remember { Animatable(0f) }
            LaunchedEffect(Unit) {
                delay(180)
                launch { pop.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = 260f)) }
                delay(120)
                tick.animateTo(1f, spring(dampingRatio = 0.5f, stiffness = 400f))
            }
            Box(Modifier.size(72.dp), contentAlignment = Alignment.Center) {
                Surface(
                    Modifier.size(72.dp).graphicsLayer { scaleX = pop.value; scaleY = pop.value; rotationZ = (1f - pop.value) * -40f },
                    shape = CookieShape(lobes = 9),
                    color = MaterialTheme.colorScheme.primary,
                ) {}
                Icon(AreaIcons.Check, null, Modifier.size(25.dp).graphicsLayer { scaleX = tick.value; scaleY = tick.value }, tint = MaterialTheme.colorScheme.onPrimary)
            }
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.connected_label), style = MaterialTheme.typography.labelMedium)
                Text(
                    server.host,
                    Modifier.padding(top = 2.dp),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (server.version != null) {
                    Chip(stringResource(R.string.connected_version, server.version), Modifier.padding(top = 8.dp))
                }
            }
        }
    }
}

@Composable
fun Chip(text: String, modifier: Modifier = Modifier, dot: Boolean = false) {
    Surface(
        modifier,
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
    ) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (dot) {
                Box(Modifier.size(8.dp).clip(RoundedCornerShape(4.dp)).background(MaterialTheme.colorScheme.primary))
                Spacer(Modifier.width(6.dp))
            }
            Text(text, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
        }
    }
}

@Composable
internal fun CheckProgress(step: CheckStep, host: String) {
    val percent = when (step) {
        CheckStep.Reaching -> 20
        CheckStep.Confirming -> 60
        CheckStep.Saving -> 100
    }
    val progressDescription = stringResource(R.string.check_progress, percent)
    Column(Modifier.padding(top = 24.dp).semantics { liveRegion = LiveRegionMode.Polite }) {
        WavyProgress(
            progress = percent / 100f,
            color = MaterialTheme.colorScheme.primary,
            trackColor = MaterialTheme.colorScheme.secondaryContainer,
            modifier = Modifier.semantics { contentDescription = progressDescription },
        )
        Column(Modifier.padding(top = 24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            CheckStep.entries.forEach { item ->
                val label = when (item) {
                    CheckStep.Reaching -> stringResource(R.string.step_reaching, host)
                    CheckStep.Confirming -> stringResource(R.string.step_confirming)
                    CheckStep.Saving -> stringResource(R.string.step_saving)
                }
                StepRow(label, item.compareTo(step).let { if (it < 0) StepState.Done else if (it == 0) StepState.Active else StepState.Pending })
            }
        }
    }
}

private enum class StepState { Done, Active, Pending }

@Composable
private fun StepRow(label: String, state: StepState) {
    val scheme = MaterialTheme.colorScheme
    val description = stringResource(
        when (state) {
            StepState.Done -> R.string.step_done
            StepState.Active -> R.string.step_active
            StepState.Pending -> R.string.step_pending
        },
    )
    Row(
        Modifier.semantics(mergeDescendants = true) { stateDescription = description },
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(28.dp), contentAlignment = Alignment.Center) {
            when (state) {
                StepState.Done -> {
                    Box(Modifier.size(28.dp).clip(RoundedCornerShape(14.dp)).background(scheme.primary), contentAlignment = Alignment.Center) {
                        Icon(AreaIcons.Check, null, Modifier.size(16.dp), tint = scheme.onPrimary)
                    }
                }
                StepState.Active -> CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 3.dp, trackColor = scheme.primaryContainer)
                StepState.Pending -> Box(Modifier.size(28.dp).clip(RoundedCornerShape(14.dp)).border(2.dp, scheme.outlineVariant, RoundedCornerShape(14.dp)))
            }
        }
        Text(
            label,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = if (state == StepState.Active) FontWeight.SemiBold else FontWeight.Normal,
            color = if (state == StepState.Pending) scheme.onSurfaceVariant else scheme.onSurface,
        )
    }
}

internal fun ServerError.messageRes(): Int = when (this) {
    ServerError.Invalid -> R.string.error_invalid
    ServerError.Insecure -> R.string.error_insecure
    ServerError.Unreachable -> R.string.error_unreachable
    ServerError.NotArea -> R.string.error_not_area
}

/**
 * Morphs between the "checking" panel and the "connected" panel: the old one fades out while the new one
 * grows in from slightly smaller, and the container animates its size with a spring instead of jumping.
 * Other state changes (typing, errors) update in place.
 */
@Composable
private fun MorphSwap(state: ServerSetupState, content: @Composable (ServerSetupState) -> Unit) {
    AnimatedContent(
        targetState = state,
        contentKey = { it.connected != null },
        transitionSpec = {
            (fadeIn(tween(260, delayMillis = 110)) + scaleIn(spring(dampingRatio = 0.7f, stiffness = 300f), initialScale = 0.86f)) togetherWith
                fadeOut(tween(110)) using SizeTransform(clip = false) { _, _ -> spring(dampingRatio = 0.8f, stiffness = 380f) }
        },
        label = "morph",
    ) { content(it) }
}
