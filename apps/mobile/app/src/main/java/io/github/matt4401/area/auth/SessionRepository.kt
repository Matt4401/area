package io.github.matt4401.area.auth

import io.github.matt4401.area.server.AddressState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.stateIn
import kotlinx.serialization.Serializable

/** A signed-in session. It is only valid on the server it was issued by, [origin]. */
@Serializable
data class Session(val token: String, val origin: String, val email: String? = null) {
    override fun toString() = "Session(origin=$origin)" // never print the token
}

interface SessionStore {
    /** Null when nothing is stored or what is stored cannot be read (e.g. its key is gone). */
    val session: Flow<Session?>
    suspend fun save(session: Session)
    suspend fun clear()
}

sealed interface SessionState {
    /** The stored session has not been read yet. */
    data object Loading : SessionState
    data object SignedOut : SessionState
    data class SignedIn(val email: String?) : SessionState
}

/**
 * Single source of truth for the session, readable synchronously by the HTTP client ([currentToken]).
 * A session issued by another server than the saved one is treated as signed out, so changing the server
 * signs the user out.
 */
class SessionRepository(
    private val store: SessionStore,
    address: StateFlow<AddressState>,
    private val api: () -> AuthApi,
    private val scope: CoroutineScope,
) {
    private val valid: StateFlow<Pair<SessionState, String?>> =
        combine(store.session, address) { session, address ->
            when {
                address is AddressState.Loading -> SessionState.Loading to null
                session != null && address is AddressState.Set && session.origin == address.server.origin ->
                    SessionState.SignedIn(session.email) to session.token
                else -> SessionState.SignedOut to null
            }
        }.stateIn(scope, SharingStarted.Eagerly, SessionState.Loading to null)

    val state: StateFlow<SessionState> = valid
        .map { it.first }
        .stateIn(scope, SharingStarted.Eagerly, SessionState.Loading)
    val currentToken: String? get() = valid.value.second

    suspend fun signIn(token: String, origin: String, email: String?) = store.save(Session(token, origin, email))

    /** Ends the session on the server, then forgets it here whatever the server answered. */
    suspend fun signOut() {
        currentToken?.let { api().logout(it) }
        store.clear()
    }

    /** Forgets the session without calling the server: used when the server already said 401. */
    fun forget() {
        scope.launch { store.clear() }
    }
}
