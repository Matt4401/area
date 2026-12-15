package io.github.matt4401.area.ui.login

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.matt4401.area.R
import io.github.matt4401.area.auth.SessionRepository
import io.github.matt4401.area.ui.components.AreaIcons
import io.github.matt4401.area.ui.components.HeroScaffold
import kotlinx.coroutines.launch

class SignedInViewModel(private val session: SessionRepository) : ViewModel() {
    fun logout() {
        viewModelScope.launch { session.signOut() }
    }
}

/** Stand-in until the workflow screens (navigation shell, #147) exist: who is signed in, and log out. */
@Composable
fun SignedInScreen(email: String?, onLogout: () -> Unit) {
    HeroScaffold(
        headline = stringResource(R.string.signed_title),
        blobColor = MaterialTheme.colorScheme.tertiaryContainer,
        sheetTop = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Surface(Modifier.size(64.dp).clearAndSetSemantics { }, shape = CircleShape, color = MaterialTheme.colorScheme.secondaryContainer) {
                    Box(contentAlignment = Alignment.Center) {
                        Text((email?.firstOrNull() ?: 'A').uppercase(), style = MaterialTheme.typography.headlineMedium)
                    }
                }
                Column {
                    Text(stringResource(R.string.signed_as), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(email ?: stringResource(R.string.signed_unknown), style = MaterialTheme.typography.titleMedium)
                }
            }
            Text(stringResource(R.string.signed_note), Modifier.padding(top = 16.dp), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        },
        sheetBottom = {
            OutlinedButton(onClick = onLogout, modifier = Modifier.fillMaxWidth().height(56.dp), shape = RoundedCornerShape(28.dp)) {
                Icon(AreaIcons.SignOut, contentDescription = null, Modifier.padding(end = 10.dp).size(24.dp))
                Text(stringResource(R.string.signed_logout), style = MaterialTheme.typography.labelLarge)
            }
        },
    )
}
