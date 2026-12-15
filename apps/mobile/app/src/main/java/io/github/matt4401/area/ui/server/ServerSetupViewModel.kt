package io.github.matt4401.area.ui.server

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.matt4401.area.server.AddressParse
import io.github.matt4401.area.server.CheckResult
import io.github.matt4401.area.server.SavedServer
import io.github.matt4401.area.server.ServerAddressRepository
import io.github.matt4401.area.server.ServerChecker
import io.github.matt4401.area.server.parseServerAddress
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class ServerError {
    Invalid, Insecure, Unreachable, NotArea;

    /** The server was tried and failed, as opposed to the text being refused before any request. */
    val isNetwork: Boolean get() = this == Unreachable || this == NotArea
}

/** The check shown to the user, in order. */
enum class CheckStep { Reaching, Confirming, Saving }

data class ServerSetupState(
    val input: String = "",
    /** Non-null while a check runs. */
    val step: CheckStep? = null,
    val error: ServerError? = null,
    /** The server just saved, shown until the user continues. */
    val connected: SavedServer? = null,
    /** Change mode only: the new origin waiting for the user to confirm the sign-out. */
    val pendingSwitch: String? = null,
    /** Settings only: re-checking the saved server. */
    val refreshing: Boolean = false,
    val refreshFailed: Boolean = false,
) {
    val checking: Boolean get() = step != null
    val canSubmit: Boolean get() = input.isNotBlank() && !checking
}

/**
 * Drives both the first-launch screen ([current] null) and "change server" ([current] set).
 * Nothing is saved unless the address answers as an AREA server.
 */
class ServerSetupViewModel(
    private val repository: ServerAddressRepository,
    private val checker: ServerChecker,
    private val allowHttp: Boolean,
    private val current: SavedServer? = null,
    initialInput: String = "",
    private val clock: () -> Long = System::currentTimeMillis,
    /** Each step stays visible at least this long, so a fast server doesn't make the progress flash. */
    private val minStepMs: Long = 700,
) : ViewModel() {
    private val _state = MutableStateFlow(ServerSetupState(input = initialInput))
    val state: StateFlow<ServerSetupState> = _state.asStateFlow()
    private var job: Job? = null

    fun onInput(value: String) = _state.update { it.copy(input = value, error = null) }

    fun submit() {
        if (!_state.value.canSubmit) return
        when (val parsed = parseServerAddress(_state.value.input, allowHttp)) {
            AddressParse.Invalid -> fail(ServerError.Invalid)
            AddressParse.InsecureScheme -> fail(ServerError.Insecure)
            is AddressParse.Valid ->
                if (current != null && parsed.origin != current.origin) {
                    _state.update { it.copy(error = null, pendingSwitch = parsed.origin) }
                } else {
                    run(parsed.origin)
                }
        }
    }

    fun confirmSwitch() {
        val origin = _state.value.pendingSwitch ?: return
        _state.update { it.copy(pendingSwitch = null) }
        run(origin)
    }

    fun dismissSwitch() = _state.update { it.copy(pendingSwitch = null) }

    /** Re-checks the saved server and updates its version and "checked" time. */
    fun refresh() {
        val saved = current ?: return
        if (_state.value.refreshing) return
        _state.update { it.copy(refreshing = true, refreshFailed = false) }
        viewModelScope.launch {
            val started = System.nanoTime()
            val result = checker.check(saved.origin)
            // Keep the spinner visible long enough to read, whatever the server's speed.
            delay((minStepMs - (System.nanoTime() - started) / 1_000_000).coerceAtLeast(0))
            if (result is CheckResult.Ok) repository.save(SavedServer(result.origin, result.version, clock()))
            _state.update { it.copy(refreshing = false, refreshFailed = result !is CheckResult.Ok) }
        }
    }

    fun cancel() {
        job?.cancel()
        _state.update { it.copy(step = null) }
    }

    /** Leaves the "connected" panel to type another address. */
    fun editAgain() = _state.update { it.copy(connected = null, error = null) }

    private fun fail(error: ServerError) = _state.update { it.copy(step = null, error = error) }

    private fun run(origin: String) {
        _state.update { it.copy(step = CheckStep.Reaching, error = null) }
        job = viewModelScope.launch {
            val started = System.nanoTime()
            val result = checker.check(origin)
            // Hold the first step long enough to read, whatever the server's speed.
            val elapsedMs = (System.nanoTime() - started) / 1_000_000
            delay((minStepMs - elapsedMs).coerceAtLeast(0))
            when (result) {
                is CheckResult.Ok -> {
                    _state.update { it.copy(step = CheckStep.Confirming) }
                    delay(minStepMs)
                    _state.update { it.copy(step = CheckStep.Saving) }
                    delay(minStepMs)
                    val server = SavedServer(result.origin, result.version, clock())
                    repository.save(server)
                    // Let the bar reach 100% and the last step read as done before the result replaces it.
                    delay(minStepMs)
                    _state.update {
                        it.copy(step = null, connected = server)
                    }
                }
                CheckResult.Unreachable -> fail(ServerError.Unreachable)
                CheckResult.NotArea -> fail(ServerError.NotArea)
            }
        }
    }
}
