package io.github.matt4401.area.ui.home

// TODO(hotfix, #336): quick and dirty. One view model for the three tabs; split and test it in the refactor.

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import io.github.matt4401.area.auth.SessionRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class HomeState(
    val workflows: List<WorkflowItem> = emptyList(),
    val runs: List<RunItem> = emptyList(),
    val loading: Boolean = true,
    val failed: Boolean = false,
    /** Set when a toggle did not go through. */
    val toggleFailed: Boolean = false,
)

class HomeViewModel(private val api: HomeApi, private val session: SessionRepository) : ViewModel() {
    private val _state = MutableStateFlow(HomeState())
    val state: StateFlow<HomeState> = _state

    init { refresh() }

    fun refresh() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            val workflows = api.workflows()
            val runs = api.runs()
            _state.update {
                it.copy(
                    workflows = workflows ?: it.workflows,
                    runs = runs ?: it.runs,
                    loading = false,
                    failed = workflows == null || runs == null,
                )
            }
        }
    }

    fun toggle(id: String, enabled: Boolean) {
        // Optimistic: flip now, put it back if the server refuses.
        setLocal(id, enabled)
        viewModelScope.launch {
            val ok = api.setEnabled(id, enabled)
            if (!ok) setLocal(id, !enabled)
            _state.update { it.copy(toggleFailed = !ok) }
        }
    }

    private fun setLocal(id: String, enabled: Boolean) =
        _state.update { s -> s.copy(workflows = s.workflows.map { if (it.id == id) it.copy(enabled = enabled) else it }) }

    fun logout() {
        viewModelScope.launch { session.signOut() }
    }
}
