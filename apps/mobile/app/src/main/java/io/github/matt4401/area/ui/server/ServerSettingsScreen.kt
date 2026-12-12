package io.github.matt4401.area.ui.server

import android.text.format.DateUtils
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.github.matt4401.area.R
import io.github.matt4401.area.server.SavedServer
import io.github.matt4401.area.ui.components.AreaIcons
import io.github.matt4401.area.ui.components.HeroScaffold
import io.github.matt4401.area.ui.components.LocalTwoPane
import io.github.matt4401.area.ui.components.MessageCard
import io.github.matt4401.area.ui.components.PrimaryButton
import io.github.matt4401.area.ui.components.ServerField
import io.github.matt4401.area.ui.components.TonalButton

/** Settings: shows the saved server and lets the user switch to another one. */
@Composable
fun ServerSettingsScreen(viewModel: ServerSetupViewModel, server: SavedServer, onClose: () -> Unit) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    BackHandler { if (state.checking) viewModel.cancel() else onClose() }
    // Once the new server is saved, show the same "You're connected" screen as first launch.
    if (state.connected != null) {
        ServerSetupContent(state, viewModel::onInput, viewModel::submit, viewModel::cancel, viewModel::editAgain, onClose)
        return
    }
    ServerSettingsContent(
        server, state, viewModel::onInput, viewModel::submit, viewModel::confirmSwitch, viewModel::dismissSwitch, viewModel::cancel, viewModel::refresh, onClose,
    )
}

@Composable
fun ServerSettingsContent(
    server: SavedServer,
    state: ServerSetupState,
    onInput: (String) -> Unit,
    onSubmit: () -> Unit,
    onConfirmSwitch: () -> Unit,
    onDismissSwitch: () -> Unit,
    onCancel: () -> Unit,
    onRefresh: () -> Unit,
    onClose: () -> Unit,
) {
    val failure = state.error?.takeIf { it.isNetwork }
    HeroScaffold(
        headline = if (state.checking) stringResource(R.string.setup_title_checking) else server.host,
        eyebrow = stringResource(R.string.settings_eyebrow),
        topStart = {
            IconButton(onClick = onClose) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.settings_back))
            }
        },
        sheetTop = { compact ->
            if (!compact && !state.checking) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Chip(
                        text = server.version?.let { stringResource(R.string.settings_connected_version, it) }
                            ?: stringResource(R.string.settings_connected),
                        dot = true,
                    )
                    Text(
                        if (state.refreshFailed) stringResource(R.string.settings_refresh_failed) else checkedAgo(server.checkedAt),
                        Modifier.weight(1f).semantics { if (state.refreshFailed) liveRegion = LiveRegionMode.Polite },
                        style = MaterialTheme.typography.labelMedium,
                        color = if (state.refreshFailed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    val turn = rememberInfiniteTransition(label = "refresh")
                        .animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing)), label = "spin")
                    IconButton(onClick = onRefresh, enabled = !state.refreshing) {
                        Icon(
                            AreaIcons.Retry,
                            contentDescription = stringResource(R.string.settings_refresh),
                            Modifier.graphicsLayer { if (state.refreshing) rotationZ = turn.value },
                        )
                    }
                }
                Text(
                    stringResource(R.string.settings_change_title),
                    Modifier.padding(top = 24.dp, bottom = 16.dp),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            ServerField(
                value = state.input,
                onValueChange = onInput,
                label = stringResource(R.string.settings_new_label),
                helper = stringResource(R.string.settings_hint),
                placeholder = stringResource(R.string.setup_placeholder),
                error = state.error?.let { stringResource(it.messageRes()) },
                locked = state.checking,
                onGo = onSubmit,
            )
            val scheme = MaterialTheme.colorScheme
            val step = state.step
            if (step != null) {
                CheckProgress(step, host = state.input.trim().substringAfter("://").trimEnd('/'))
            } else if (compact && LocalTwoPane.current) {
                // Keyboard up on a short two-pane layout: no room for the card; the field already carries the error text.
            } else if (failure != null) {
                MessageCard(stringResource(R.string.error_card), AreaIcons.ErrorCircle, scheme.errorContainer, scheme.onErrorContainer, Modifier.padding(top = 16.dp), live = true)
            } else {
                MessageCard(stringResource(R.string.settings_warning), AreaIcons.InfoCircle, scheme.tertiaryContainer, scheme.onTertiaryContainer, Modifier.padding(top = 16.dp))
            }
        },
        sheetBottom = {
            if (state.checking) {
                TonalButton(stringResource(R.string.cancel), onCancel, Modifier.fillMaxWidth())
            } else Row(Modifier.fillMaxWidth().padding(bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TonalButton(stringResource(R.string.cancel), onClose, Modifier.weight(38f), RoundedCornerShape(28.dp, 8.dp, 8.dp, 28.dp))
                PrimaryButton(
                    if (failure != null) stringResource(R.string.setup_retry) else stringResource(R.string.setup_submit),
                    onSubmit,
                    Modifier.weight(62f),
                    enabled = state.canSubmit,
                    shape = RoundedCornerShape(8.dp, 28.dp, 28.dp, 8.dp),
                )
            }
        },
    )
    state.pendingSwitch?.let { target ->
        SwitchServerDialog(server.host, target.substringAfter("://"), onConfirmSwitch, onDismissSwitch)
    }
}

@Composable
private fun checkedAgo(checkedAt: Long): String {
    val now = remember(checkedAt) { System.currentTimeMillis() }
    if (now - checkedAt < DateUtils.MINUTE_IN_MILLIS) return stringResource(R.string.settings_checked_now)
    val relative = DateUtils.getRelativeTimeSpanString(checkedAt, now, DateUtils.MINUTE_IN_MILLIS).toString()
    return stringResource(R.string.settings_checked, relative)
}
