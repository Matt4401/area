package io.github.matt4401.area.server

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

/** A server the user connected to. [version] is null when the server does not report one. */
data class SavedServer(val origin: String, val version: String?, val checkedAt: Long) {
    val host: String get() = origin.substringAfter("://")
}

interface ServerAddressStore {
    val server: Flow<SavedServer?>
    suspend fun save(server: SavedServer)
}

class DataStoreServerAddressStore(private val dataStore: DataStore<Preferences>) : ServerAddressStore {
    override val server: Flow<SavedServer?> = dataStore.data.map { prefs ->
        prefs[ORIGIN]?.let { SavedServer(it, prefs[VERSION], prefs[CHECKED_AT] ?: 0L) }
    }

    override suspend fun save(server: SavedServer) {
        dataStore.edit {
            it[ORIGIN] = server.origin
            if (server.version != null) it[VERSION] = server.version else it.remove(VERSION)
            it[CHECKED_AT] = server.checkedAt
        }
    }

    private companion object {
        val ORIGIN = stringPreferencesKey("server_origin")
        val VERSION = stringPreferencesKey("server_version")
        val CHECKED_AT = longPreferencesKey("server_checked_at")
    }
}

sealed interface AddressState {
    /** The stored value has not been read yet. */
    data object Loading : AddressState
    data object Unset : AddressState
    data class Set(val server: SavedServer) : AddressState
}

/** Single source of truth for the server address, readable synchronously by the HTTP client. */
class ServerAddressRepository(private val store: ServerAddressStore, scope: CoroutineScope) {
    val state: StateFlow<AddressState> = store.server
        .map { if (it == null) AddressState.Unset else AddressState.Set(it) }
        .stateIn(scope, SharingStarted.Eagerly, AddressState.Loading)

    val currentOrigin: String? get() = (state.value as? AddressState.Set)?.server?.origin

    /** Replaces the saved server. Changing server is also where a stored session must be cleared. */
    suspend fun save(server: SavedServer) = store.save(server)
}
