package io.github.matt4401.area.ui.server

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import io.github.matt4401.area.R
import io.github.matt4401.area.ui.components.AreaIcons

@Composable
fun HelpDialog(onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceContainer,
        title = { Text(stringResource(R.string.help_title)) },
        text = { Text(stringResource(R.string.help_body)) },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.help_close)) } },
    )
}

@Composable
fun SwitchServerDialog(from: String, to: String, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surfaceContainer,
        icon = { Icon(AreaIcons.SignOut, contentDescription = null) },
        title = {
            Text(stringResource(R.string.switch_title), Modifier.fillMaxWidth(), textAlign = TextAlign.Center)
        },
        text = { Text(stringResource(R.string.switch_body, from, to)) },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
        confirmButton = { TextButton(onClick = onConfirm) { Text(stringResource(R.string.switch_confirm)) } },
    )
}
