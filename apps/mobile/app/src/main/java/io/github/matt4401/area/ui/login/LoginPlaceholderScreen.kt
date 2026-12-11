package io.github.matt4401.area.ui.login

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.matt4401.area.R
import io.github.matt4401.area.ui.components.HeroScaffold

/**
 * Stand-in for the real login (separate issue). It carries the server row and the way into the
 * "change server" settings, which is what the server address feature needs.
 */
@Composable
fun LoginPlaceholderScreen(host: String, onChangeServer: () -> Unit) {
    val changeDescription = stringResource(R.string.login_change_description)
    HeroScaffold(
        headline = stringResource(R.string.login_title),
        sheetTop = {
            Surface(
                Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(24.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHighest,
            ) {
                Row(
                    Modifier.padding(start = 20.dp, top = 8.dp, bottom = 8.dp, end = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.login_server), style = MaterialTheme.typography.labelMedium)
                        Text(host, style = MaterialTheme.typography.titleMedium)
                    }
                    TextButton(onClick = onChangeServer, modifier = Modifier.semantics { contentDescription = changeDescription }) {
                        Text(stringResource(R.string.login_change))
                    }
                }
            }
            Text(
                stringResource(R.string.login_unavailable),
                Modifier.padding(top = 20.dp, start = 8.dp),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        },
        sheetBottom = {},
    )
}
