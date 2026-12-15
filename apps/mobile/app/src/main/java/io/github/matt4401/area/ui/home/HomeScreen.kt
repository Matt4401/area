package io.github.matt4401.area.ui.home

// TODO(hotfix, #336): quick and dirty, written without a mock. Needs a real design pass, adaptive layouts,
// proper empty/error states, TalkBack review and tests. Replace the whole package.

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.matt4401.area.R
import io.github.matt4401.area.ui.components.AreaIcons

enum class HomeTab(val label: Int) {
    Workflows(R.string.tab_workflows), Runs(R.string.tab_runs), Settings(R.string.tab_settings)
}

@Composable
fun HomeScreen(
    state: HomeState,
    email: String?,
    host: String,
    tab: HomeTab,
    onTab: (HomeTab) -> Unit,
    onRefresh: () -> Unit,
    onToggle: (String, Boolean) -> Unit,
    onChangeServer: () -> Unit,
    onLogout: () -> Unit,
) {
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize().safeDrawingPadding()) {
                Text(
                    stringResource(tab.label),
                    Modifier.padding(horizontal = 24.dp, vertical = 16.dp),
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                // Bottom padding keeps the last item clear of the floating pill.
                val content = PaddingValues(start = 16.dp, end = 16.dp, bottom = 120.dp)
                when (tab) {
                    HomeTab.Workflows -> WorkflowsTab(state, onRefresh, onToggle, content)
                    HomeTab.Runs -> RunsTab(state, onRefresh, content)
                    HomeTab.Settings -> SettingsTab(email, host, onChangeServer, onLogout, content)
                }
            }
            NavPill(tab, onTab, Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 16.dp))
        }
    }
}

@Composable
private fun NavPill(selected: HomeTab, onSelect: (HomeTab) -> Unit, modifier: Modifier) {
    Surface(modifier, shape = CircleShape, color = MaterialTheme.colorScheme.secondaryContainer, shadowElevation = 8.dp) {
        Row(Modifier.padding(6.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            HomeTab.entries.forEach { tab ->
                val on = tab == selected
                Surface(
                    Modifier.semantics { role = Role.Tab; this.selected = on }.clickable { onSelect(tab) },
                    shape = CircleShape,
                    color = if (on) MaterialTheme.colorScheme.primary else Color.Transparent,
                    contentColor = if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSecondaryContainer,
                ) {
                    Text(stringResource(tab.label), Modifier.padding(horizontal = 20.dp, vertical = 12.dp), style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

@Composable
private fun Hint(text: String) =
    Text(text, Modifier.padding(8.dp), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

@Composable
private fun WorkflowsTab(state: HomeState, onRefresh: () -> Unit, onToggle: (String, Boolean) -> Unit, padding: PaddingValues) {
    LazyColumn(contentPadding = padding, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (state.failed || state.toggleFailed) item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.home_error), Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
                TextButton(onRefresh) { Text(stringResource(R.string.setup_retry)) }
            }
        }
        if (state.workflows.isEmpty() && !state.loading) item { Hint(stringResource(R.string.workflows_empty)) }
        items(state.workflows, key = { it.id }) { workflow ->
            Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(24.dp)) {
                Row(Modifier.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(workflow.name, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                    Switch(workflow.enabled, { onToggle(workflow.id, it) })
                }
            }
        }
    }
}

@Composable
private fun RunsTab(state: HomeState, onRefresh: () -> Unit, padding: PaddingValues) {
    LazyColumn(contentPadding = padding) {
        if (state.failed) item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.home_error), Modifier.weight(1f), color = MaterialTheme.colorScheme.error)
                TextButton(onRefresh) { Text(stringResource(R.string.setup_retry)) }
            }
        }
        if (state.runs.isEmpty() && !state.loading) item { Hint(stringResource(R.string.runs_empty)) }
        items(state.runs, key = { it.id }) { run ->
            val ok = run.status == "succeeded"
            val failed = run.status == "failed"
            val label = stringResource(if (ok) R.string.run_succeeded else if (failed) R.string.run_failed else R.string.run_running)
            Row(Modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    if (ok) AreaIcons.Check else if (failed) AreaIcons.ErrorCircle else AreaIcons.Retry,
                    contentDescription = label,
                    Modifier.size(24.dp),
                    tint = if (failed) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                )
                Column(Modifier.weight(1f)) {
                    Text(run.workflowName ?: run.workflowId, style = MaterialTheme.typography.titleSmall)
                    Text(
                        listOfNotNull(label, run.startedAt?.replace('T', ' ')?.substringBefore('.')).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            HorizontalDivider()
        }
    }
}

@Composable
private fun SettingsTab(email: String?, host: String, onChangeServer: () -> Unit, onLogout: () -> Unit, padding: PaddingValues) {
    Column(Modifier.padding(padding).padding(horizontal = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(24.dp)) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.signed_as), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(email ?: stringResource(R.string.signed_unknown), style = MaterialTheme.typography.titleMedium)
            }
        }
        Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(24.dp)) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.settings_eyebrow), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(host, style = MaterialTheme.typography.titleMedium)
                TextButton(onChangeServer, Modifier.padding(top = 4.dp)) { Text(stringResource(R.string.settings_change_title)) }
            }
        }
        OutlinedButton(onLogout, Modifier.fillMaxWidth(), shape = RoundedCornerShape(28.dp)) {
            Icon(AreaIcons.SignOut, contentDescription = null, Modifier.padding(end = 10.dp).size(24.dp))
            Text(stringResource(R.string.signed_logout), style = MaterialTheme.typography.labelLarge)
        }
    }
}
