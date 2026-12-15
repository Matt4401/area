package io.github.matt4401.area.ui.login

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.matt4401.area.auth.AuthApi
import io.github.matt4401.area.auth.AuthOutcome
import io.github.matt4401.area.auth.GoogleResult
import io.github.matt4401.area.auth.ResendOutcome
import io.github.matt4401.area.auth.SessionRepository
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

enum class Attempt { None, Local, Google }

/** Mapped to strings in the UI. */
enum class LoginError {
    InvalidCredentials, NoGoogleAccount, GoogleFailed, GoogleRejected, GoogleConflict, GoogleUnavailable, TooManyRequests, Offline, Server
}

/** The "check your inbox" step after logging in with an unconfirmed account. [email] is null for a username. */
data class ConfirmState(
    val email: String?,
    val cooldownSec: Int = 0,
    val resent: Boolean = false,
    val checking: Boolean = false,
    val stillWaiting: Boolean = false,
    val error: LoginError? = null,
) {
    val canResend: Boolean get() = email != null && cooldownSec == 0
}

data class LoginState(
    val identifier: String = "",
    val password: String = "",
    val busy: Attempt = Attempt.None,
    /** The last attempt that failed, so "Try again" repeats the right one. */
    val lastAttempt: Attempt = Attempt.None,
    val error: LoginError? = null,
    val confirm: ConfirmState? = null,
) {
    val canSubmit: Boolean get() = identifier.isNotBlank() && password.isNotEmpty() && busy == Attempt.None
}

class LoginViewModel(
    private val api: AuthApi,
    private val session: SessionRepository,
    private val origin: () -> String?,
    private val clock: () -> Long = System::currentTimeMillis,
    private val resendCooldownSec: Int = 60,
    private val recheckMinMs: Long = 3_000,
    private val tickMs: Long = 1_000,
) : ViewModel() {
    private val _state = MutableStateFlow(LoginState())
    val state: StateFlow<LoginState> = _state.asStateFlow()
    private var lastCheckAt = 0L
    private var cooldownJob: Job? = null

    fun onIdentifier(value: String) = _state.update { it.copy(identifier = value, error = null) }
    fun onPassword(value: String) = _state.update { it.copy(password = value, error = null) }

    fun submit() {
        val s = _state.value
        if (!s.canSubmit) return
        _state.update { it.copy(busy = Attempt.Local, error = null) }
        viewModelScope.launch { finish(api.login(s.identifier, s.password), Attempt.Local) }
    }

    /** [fetch] asks Google for an ID token for the given nonce; it needs an Activity, so the UI supplies it. */
    fun signInWithGoogle(fetch: suspend (nonce: String) -> GoogleResult) {
        if (_state.value.busy != Attempt.None) return
        _state.update { it.copy(busy = Attempt.Google, error = null) }
        viewModelScope.launch {
            val nonce = UUID.randomUUID().toString()
            when (val result = fetch(nonce)) {
                is GoogleResult.Token -> finish(api.googleIdToken(result.idToken, nonce), Attempt.Google)
                GoogleResult.Cancelled -> _state.update { it.copy(busy = Attempt.None) }
                GoogleResult.NoAccount -> fail(LoginError.NoGoogleAccount, Attempt.Google)
                GoogleResult.Failed -> fail(LoginError.GoogleFailed, Attempt.Google)
            }
        }
    }

    /** Tries the login again, to see whether the email got confirmed. [manual] shows feedback when it did not. */
    fun recheck(manual: Boolean) {
        val s = _state.value
        val confirm = s.confirm ?: return
        if (confirm.checking || s.busy != Attempt.None) return
        if (!manual && clock() - lastCheckAt < recheckMinMs) return
        lastCheckAt = clock()
        _state.update { it.copy(confirm = confirm.copy(checking = true, stillWaiting = false, error = null)) }
        viewModelScope.launch { finish(api.login(s.identifier, s.password), Attempt.Local, manual) }
    }

    fun resend() {
        val confirm = _state.value.confirm ?: return
        val email = confirm.email
        if (!confirm.canResend || email == null) return
        viewModelScope.launch {
            when (api.resendConfirmation(email)) {
                ResendOutcome.Sent -> { setConfirm { it.copy(resent = true, error = null) }; startCooldown() }
                ResendOutcome.TooManyRequests -> { setConfirm { it.copy(error = LoginError.TooManyRequests) }; startCooldown() }
                ResendOutcome.Offline -> setConfirm { it.copy(error = LoginError.Offline) }
            }
        }
    }

    fun backToLogin() {
        cooldownJob?.cancel()
        _state.update { it.copy(confirm = null, password = "", error = null) }
    }

    private suspend fun finish(outcome: AuthOutcome, attempt: Attempt, manualCheck: Boolean = false) {
        when (outcome) {
            is AuthOutcome.Success -> {
                val server = origin() ?: return fail(LoginError.Server, attempt)
                val email = outcome.email ?: api.me(outcome.token)?.email
                session.signIn(outcome.token, server, email)
                cooldownJob?.cancel()
                _state.value = LoginState(identifier = _state.value.identifier)
            }
            AuthOutcome.EmailNotConfirmed -> _state.update {
                val id = it.identifier.trim()
                val confirm = it.confirm?.copy(checking = false, stillWaiting = manualCheck)
                    ?: ConfirmState(email = id.takeIf { v -> '@' in v })
                it.copy(busy = Attempt.None, error = null, confirm = confirm)
            }
            AuthOutcome.InvalidCredentials -> fail(LoginError.InvalidCredentials, attempt)
            AuthOutcome.TooManyRequests -> fail(LoginError.TooManyRequests, attempt)
            AuthOutcome.GoogleRejected -> fail(LoginError.GoogleRejected, attempt)
            AuthOutcome.GoogleConflict -> fail(LoginError.GoogleConflict, attempt)
            AuthOutcome.GoogleUnavailable -> fail(LoginError.GoogleUnavailable, attempt)
            AuthOutcome.Offline -> fail(LoginError.Offline, attempt)
            AuthOutcome.ServerError -> fail(LoginError.Server, attempt)
        }
    }

    private fun fail(error: LoginError, attempt: Attempt) = _state.update {
        // While on the confirmation step the error belongs to it, not to the login form.
        if (it.confirm != null) it.copy(busy = Attempt.None, confirm = it.confirm.copy(checking = false, error = error))
        else it.copy(busy = Attempt.None, lastAttempt = attempt, error = error)
    }

    private fun setConfirm(change: (ConfirmState) -> ConfirmState) = _state.update { s -> s.copy(confirm = s.confirm?.let(change)) }

    private fun startCooldown() {
        cooldownJob?.cancel()
        setConfirm { it.copy(cooldownSec = resendCooldownSec) }
        cooldownJob = viewModelScope.launch {
            repeat(resendCooldownSec) {
                delay(tickMs)
                setConfirm { c -> c.copy(cooldownSec = (c.cooldownSec - 1).coerceAtLeast(0)) }
            }
        }
    }
}
