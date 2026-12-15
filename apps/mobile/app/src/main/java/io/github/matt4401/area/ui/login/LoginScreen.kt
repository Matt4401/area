package io.github.matt4401.area.ui.login

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.matt4401.area.R
import io.github.matt4401.area.ui.components.AreaIcons
import io.github.matt4401.area.ui.components.HeroScaffold
import io.github.matt4401.area.ui.components.LanguageToggle
import io.github.matt4401.area.ui.components.LinkButton
import io.github.matt4401.area.ui.components.PrimaryButton

/** The login form: identifier + password, then Google. The server pill (top right) opens the server settings. */
@Composable
fun LoginScreen(
    state: LoginState,
    host: String,
    googleEnabled: Boolean,
    onIdentifier: (String) -> Unit,
    onPassword: (String) -> Unit,
    onSubmit: () -> Unit,
    onGoogle: () -> Unit,
    onAddGoogleAccount: () -> Unit,
    onChangeServer: () -> Unit,
) {
    val busy = state.busy != Attempt.None
    val invalid = state.error == LoginError.InvalidCredentials
    var reveal by rememberSaveable { mutableStateOf(false) }
    val retry = if (state.lastAttempt == Attempt.Google) onGoogle else onSubmit
    HeroScaffold(
        headline = stringResource(R.string.login_title),
        blobColor = MaterialTheme.colorScheme.tertiaryContainer,
        topStart = {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                LanguageToggle()
                ServerPill(host, enabled = !busy, onClick = onChangeServer)
            }
        },
        sheetTop = {
            state.error?.let { ErrorCard(it, onRetry = retry, onAddGoogleAccount = onAddGoogleAccount) }
            OutlinedTextField(
                value = state.identifier,
                onValueChange = onIdentifier,
                modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Username + ContentType.EmailAddress },
                enabled = !busy,
                label = { Text(stringResource(R.string.login_identifier)) },
                isError = invalid,
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next, autoCorrectEnabled = false),
            )
            Spacer(Modifier.height(4.dp))
            OutlinedTextField(
                value = state.password,
                onValueChange = onPassword,
                modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Password },
                enabled = !busy,
                label = { Text(stringResource(R.string.login_password)) },
                isError = invalid,
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { onSubmit() }),
                trailingIcon = {
                    IconButton(onClick = { reveal = !reveal }) {
                        Icon(
                            painterResource(if (reveal) R.drawable.ic_visibility_off else R.drawable.ic_visibility),
                            contentDescription = stringResource(if (reveal) R.string.login_hide else R.string.login_show),
                        )
                    }
                },
            )
            // Reset needs an API that does not exist yet; shown disabled so the layout is final.
            TextButton(onClick = {}, enabled = false) { Text(stringResource(R.string.login_forgot_soon)) }
        },
        sheetBottom = {
            PrimaryButton(
                text = stringResource(if (state.busy == Attempt.Local) R.string.login_busy else R.string.login_submit),
                onClick = onSubmit,
                enabled = state.canSubmit,
            )
            run {
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    HorizontalDivider(Modifier.weight(1f))
                    Text(stringResource(R.string.login_or), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    HorizontalDivider(Modifier.weight(1f))
                }
                OutlinedButton(onClick = onGoogle, enabled = googleEnabled && !busy, modifier = Modifier.fillMaxWidth().height(56.dp), shape = RoundedCornerShape(28.dp)) {
                    if (state.busy == Attempt.Google) {
                        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.size(10.dp))
                        Text(stringResource(R.string.login_busy), style = MaterialTheme.typography.labelLarge)
                    } else {
                        Text(stringResource(R.string.login_google), style = MaterialTheme.typography.labelLarge)
                    }
                }
                if (!googleEnabled) {
                    Text(
                        stringResource(R.string.login_google_not_configured),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
            }
            // The register screen is a separate issue (#149); the link appears with it.
        },
    )
}

@Composable
private fun ServerPill(host: String, enabled: Boolean, onClick: () -> Unit) {
    val description = stringResource(R.string.login_server_description, host)
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.heightIn(min = 48.dp).semantics { contentDescription = description },
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
    ) {
        Row(Modifier.padding(start = 12.dp, end = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(AreaIcons.Link, contentDescription = null, Modifier.size(20.dp))
            Text(host, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 160.dp))
        }
    }
}

/** Error card with its action inside (retry, or add a Google account), announced politely to TalkBack. */
@Composable
internal fun ErrorCard(error: LoginError, onRetry: () -> Unit, onAddGoogleAccount: () -> Unit = {}) {
    val scheme = MaterialTheme.colorScheme
    val message = stringResource(
        when (error) {
            LoginError.InvalidCredentials -> R.string.error_credentials
            LoginError.NoGoogleAccount -> R.string.error_no_google
            LoginError.GoogleFailed -> R.string.error_google_failed
            LoginError.GoogleRejected -> R.string.error_google_rejected
            LoginError.GoogleConflict -> R.string.error_google_conflict
            LoginError.GoogleUnavailable -> R.string.error_google_unavailable
            LoginError.TooManyRequests -> R.string.error_too_many
            LoginError.Offline -> R.string.error_offline
            LoginError.Server -> R.string.error_server
        },
    )
    val action: Pair<Int, () -> Unit>? = when (error) {
        LoginError.NoGoogleAccount -> R.string.error_add_google to onAddGoogleAccount
        LoginError.GoogleFailed, LoginError.GoogleRejected, LoginError.Offline, LoginError.Server -> R.string.error_retry to onRetry
        else -> null
    }
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(24.dp), color = scheme.errorContainer, contentColor = scheme.onErrorContainer) {
        Column(
            Modifier.padding(start = 20.dp, top = 16.dp, end = 12.dp, bottom = if (action == null) 16.dp else 8.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Icon(AreaIcons.ErrorCircle, contentDescription = null, Modifier.size(24.dp))
                Text(message, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            }
            action?.let { (label, click) -> TextButton(onClick = click, Modifier.align(Alignment.End)) { Text(stringResource(label)) } }
        }
    }
}

/** Shown after logging in with an account whose email is not confirmed yet. */
@Composable
fun ConfirmScreen(
    state: ConfirmState,
    onResend: () -> Unit,
    onCheck: () -> Unit,
    onBack: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    HeroScaffold(
        headline = stringResource(R.string.confirm_title),
        blobColor = scheme.tertiaryContainer,
        sheetTop = {
            if (state.email != null) {
                Text(stringResource(R.string.confirm_body), style = MaterialTheme.typography.bodyLarge, color = scheme.onSurfaceVariant)
                Text(state.email, style = MaterialTheme.typography.titleMedium)
            } else {
                Text(stringResource(R.string.confirm_body_username), style = MaterialTheme.typography.bodyLarge, color = scheme.onSurfaceVariant)
            }
            Row(Modifier.padding(top = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                Text(
                    stringResource(if (state.stillWaiting) R.string.confirm_still_waiting else R.string.confirm_waiting),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
            if (state.resent) {
                Surface(Modifier.fillMaxWidth().padding(top = 16.dp), shape = RoundedCornerShape(24.dp), color = scheme.surfaceContainerHighest) {
                    Row(Modifier.padding(20.dp, 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Icon(AreaIcons.InfoCircle, contentDescription = null, Modifier.size(24.dp))
                        Text(stringResource(R.string.confirm_sent), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            state.error?.let { Column(Modifier.padding(top = 16.dp)) { ErrorCard(it, onRetry = onCheck) } }
        },
        sheetBottom = {
            PrimaryButton(text = stringResource(R.string.confirm_check), onClick = onCheck, enabled = !state.checking)
            if (state.email != null) {
                OutlinedButton(onClick = onResend, enabled = state.canResend, modifier = Modifier.fillMaxWidth().height(56.dp), shape = RoundedCornerShape(28.dp)) {
                    Text(
                        if (state.canResend) stringResource(R.string.confirm_resend)
                        else stringResource(R.string.confirm_resend_in, state.cooldownSec / 60, state.cooldownSec % 60),
                        style = MaterialTheme.typography.labelLarge,
                    )
                }
            }
            Text(stringResource(R.string.confirm_spam), Modifier.padding(horizontal = 8.dp, vertical = 8.dp), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            LinkButton(stringResource(R.string.confirm_back), onClick = onBack)
        },
    )
}
