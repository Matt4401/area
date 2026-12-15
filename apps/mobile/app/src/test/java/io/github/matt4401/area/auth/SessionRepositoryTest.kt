package io.github.matt4401.area.auth

import io.github.matt4401.area.server.AddressState
import io.github.matt4401.area.server.SavedServer
import io.github.matt4401.area.server.areaHttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SessionRepositoryTest {
    private class FakeSessionStore(initial: Session? = null) : SessionStore {
        val value = MutableStateFlow(initial)
        override val session = value
        override suspend fun save(session: Session) { value.value = session }
        override suspend fun clear() { value.value = null }
    }

    private val a = SavedServer("https://a.example.com", null, 0)
    private val b = SavedServer("https://b.example.com", null, 0)

    private val dispatcher = UnconfinedTestDispatcher()

    @Before fun setUp() = Dispatchers.setMain(dispatcher)
    @After fun tearDown() = Dispatchers.resetMain()

    private fun TestScope.repo(
        store: FakeSessionStore,
        address: MutableStateFlow<AddressState>,
        logouts: MutableList<String> = mutableListOf(),
    ): SessionRepository {
        val engine = MockEngine.create {
            dispatcher = Dispatchers.Unconfined
            addHandler { request -> logouts += request.headers["Authorization"].orEmpty(); respond("", HttpStatusCode.NoContent) }
        }
        return SessionRepository(store, address, { AuthApi(areaHttpClient(engine) { "https://a.example.com" }) }, CoroutineScope(dispatcher + SupervisorJob()))
    }

    @Test fun waitsForTheAddressThenReportsSignedIn() = runTest {
        val address = MutableStateFlow<AddressState>(AddressState.Loading)
        val repo = repo(FakeSessionStore(Session("t", a.origin, "ada@example.com")), address)
        assertEquals(SessionState.Loading, repo.state.value)
        address.value = AddressState.Set(a)
        assertEquals(SessionState.SignedIn("ada@example.com"), repo.state.value)
        assertEquals("t", repo.currentToken)
    }

    @Test fun aSessionFromAnotherServerIsSignedOut() = runTest {
        val address = MutableStateFlow<AddressState>(AddressState.Set(a))
        val repo = repo(FakeSessionStore(Session("t", a.origin)), address)
        address.value = AddressState.Set(b)
        assertEquals(SessionState.SignedOut, repo.state.value)
        assertNull(repo.currentToken)
    }

    @Test fun signOutCallsTheServerThenForgets() = runTest {
        val store = FakeSessionStore(Session("t", a.origin))
        val logouts = mutableListOf<String>()
        val repo = repo(store, MutableStateFlow(AddressState.Set(a)), logouts)
        repo.signOut()
        assertEquals(listOf("Bearer t"), logouts)
        assertNull(store.value.value)
        assertEquals(SessionState.SignedOut, repo.state.value)
    }

    @Test fun signInThenForgetAfterA401() = runTest {
        val store = FakeSessionStore()
        val repo = repo(store, MutableStateFlow(AddressState.Set(a)))
        repo.signIn("t", a.origin, null)
        assertEquals(SessionState.SignedIn(null), repo.state.value)
        repo.forget()
        assertNull(store.value.value)
    }

    @Test fun sessionNeverPrintsItsToken() {
        assertFalse(Session("secret-token", a.origin).toString().contains("secret-token"))
    }
}
