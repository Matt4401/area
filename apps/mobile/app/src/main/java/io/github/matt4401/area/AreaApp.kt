package io.github.matt4401.area

import android.app.Application
import android.content.Context
import androidx.datastore.preferences.preferencesDataStore
import io.github.matt4401.area.auth.AuthApi
import io.github.matt4401.area.auth.DataStoreSessionStore
import io.github.matt4401.area.auth.KeystoreTextCipher
import io.github.matt4401.area.auth.SessionRepository
import io.github.matt4401.area.server.DataStoreServerAddressStore
import io.github.matt4401.area.server.ServerAddressRepository
import io.github.matt4401.area.server.ServerChecker
import io.github.matt4401.area.server.areaHttpClient
import io.github.matt4401.area.ui.home.HomeApi
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob

private val Context.settingsDataStore by preferencesDataStore(name = "settings")
// Own file so backup rules can exclude it.
private val Context.sessionDataStore by preferencesDataStore(name = "session")

class AreaApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}

/** Hand-wired dependencies; small enough not to need a DI framework yet. */
class AppContainer(context: Context) {
    private val scope = CoroutineScope(SupervisorJob())
    val serverAddress = ServerAddressRepository(DataStoreServerAddressStore(context.settingsDataStore), scope)
    val httpClient = areaHttpClient(
        OkHttp.create(),
        token = { session.currentToken },
        onUnauthorized = { session.forget() },
    ) { serverAddress.currentOrigin }
    val serverChecker = ServerChecker(httpClient)
    val authApi = AuthApi(httpClient)
    val homeApi = HomeApi(httpClient)
    val session: SessionRepository =
        SessionRepository(DataStoreSessionStore(context.sessionDataStore, KeystoreTextCipher()), serverAddress.state, { authApi }, scope)
}
