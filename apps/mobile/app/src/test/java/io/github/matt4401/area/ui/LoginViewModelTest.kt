package io.github.matt4401.area.ui

import io.github.matt4401.area.auth.AuthApi
import io.github.matt4401.area.auth.GoogleResult
import io.github.matt4401.area.auth.Session
import io.github.matt4401.area.auth.SessionRepository
import io.github.matt4401.area.auth.SessionState
import io.github.matt4401.area.auth.SessionStore
import io.github.matt4401.area.server.AddressState
import io.github.matt4401.area.server.SavedServer
import io.github.matt4401.area.server.areaHttpClient
import io.github.matt4401.area.ui.login.Attempt
import io.github.matt4401.area.ui.login.LoginError
import io.github.matt4401.area.ui.login.LoginViewModel
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.ExperimentalCoroutinesApi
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
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class LoginViewModelTest {
    private class FakeSessionStore : SessionStore {
        val value = MutableStateFlow<Session?>(null)
        override val session = value
        override suspend fun save(session: Session) { value.value = session }
        override suspend fun clear() { value.value = null }
    }

    /** Scripted server: each route returns the next queued response, the last one repeating. */
    private class Server {
        val login = ArrayDeque<Pair<HttpStatusCode, String>>()
        val google = ArrayDeque<Pair<HttpStatusCode, String>>()
        var resend = HttpStatusCode.Accepted
        val calls = mutableListOf<String>()
        var lastBody = ""
        private fun next(q: ArrayDeque<Pair<HttpStatusCode, String>>) = if (q.size > 1) q.removeFirst() else q.first()
        suspend fun MockRequestHandleScope.handle(request: io.ktor.client.request.HttpRequestData): io.ktor.client.request.HttpResponseData {
            val path = request.url.encodedPath.removePrefix("/api/")
            calls += path
            lastBody = String(request.body.toByteArray())
            val h = headersOf(HttpHeaders.ContentType, "application/json")
            return when (path) {
                "auth/login" -> next(login).let { respond(it.second, it.first, h) }
                "auth/google/id-token" -> next(google).let { respond(it.second, it.first, h) }
                "auth/confirm/resend" -> respond("", resend)
                "auth/me" -> respond("""{"id":"1","email":"g@example.com"}""", HttpStatusCode.OK, h)
                else -> respond("", HttpStatusCode.NoContent)
            }
        }
    }

    private val origin = SavedServer("https://area.test", null, 0)
    private val dispatcher = UnconfinedTestDispatcher()
    private val ok = HttpStatusCode.OK to """{"user":{"id":"1","email":"ada@example.com","username":"ada"},"token":"tok"}"""
    private val notConfirmed = HttpStatusCode.Forbidden to """{"code":"email_not_confirmed"}"""
    private val badPassword = HttpStatusCode.Unauthorized to """{"code":"invalid_credentials"}"""

    @Before fun setUp() = Dispatchers.setMain(dispatcher)
    @After fun tearDown() = Dispatchers.resetMain()

    private class Rig(val vm: LoginViewModel, val server: Server, val store: FakeSessionStore, val session: SessionRepository)

    private fun TestScope.rig(configure: Server.() -> Unit, now: () -> Long = { 0L }): Rig {
        val server = Server().apply(configure)
        val engine = MockEngine.create { this.dispatcher = Dispatchers.Unconfined; addHandler { request -> with(server) { handle(request) } } }
        val api = AuthApi(areaHttpClient(engine) { origin.origin })
        val store = FakeSessionStore()
        val session = SessionRepository(store, MutableStateFlow(AddressState.Set(origin)), { api }, CoroutineScope(dispatcher + SupervisorJob()))
        return Rig(LoginViewModel(api, session, { origin.origin }, clock = now, recheckMinMs = 3_000), server, store, session)
    }

    private fun Rig.fill(id: String = "ada", pw: String = "pw") { vm.onIdentifier(id); vm.onPassword(pw) }

    @Test fun canSubmitNeedsBothFieldsAndNoRequestInFlight() = runTest {
        val r = rig({ login += ok })
        assertFalse(r.vm.state.value.canSubmit)
        r.vm.onIdentifier("ada")
        assertFalse(r.vm.state.value.canSubmit)
        r.vm.onPassword("pw")
        assertTrue(r.vm.state.value.canSubmit)
    }

    @Test fun localLoginStoresTheSessionAndClearsThePassword() = runTest {
        val r = rig({ login += ok })
        r.fill()
        r.vm.submit()
        assertEquals(Session("tok", origin.origin, "ada@example.com"), r.store.value.value)
        assertEquals(SessionState.SignedIn("ada@example.com"), r.session.state.value)
        assertEquals("", r.vm.state.value.password)
        assertEquals(Attempt.None, r.vm.state.value.busy)
    }

    @Test fun wrongPasswordShowsAnErrorAndEditingClearsIt() = runTest {
        val r = rig({ login += badPassword })
        r.fill()
        r.vm.submit()
        assertEquals(LoginError.InvalidCredentials, r.vm.state.value.error)
        assertNull(r.store.value.value)
        r.vm.onPassword("pw2")
        assertNull(r.vm.state.value.error)
    }

    @Test fun offlineKeepsTheAttemptSoRetryRepeatsIt() = runTest {
        val r = rig({ login += (HttpStatusCode.BadGateway to "") })
        r.fill()
        r.vm.submit()
        assertEquals(LoginError.Server, r.vm.state.value.error)
        assertEquals(Attempt.Local, r.vm.state.value.lastAttempt)
    }

    @Test fun unconfirmedAccountOpensTheConfirmStepAndKeepsTheEmail() = runTest {
        val r = rig({ login += notConfirmed })
        r.fill("ada@example.com")
        r.vm.submit()
        val confirm = r.vm.state.value.confirm!!
        assertEquals("ada@example.com", confirm.email)
        assertTrue(confirm.canResend)
        assertNull(r.vm.state.value.error)
    }

    @Test fun aUsernameCannotResendUntilTheServerAllowsIt() = runTest {
        val r = rig({ login += notConfirmed })
        r.fill("ada")
        r.vm.submit()
        assertFalse(r.vm.state.value.confirm!!.canResend)
        r.vm.resend()
        assertFalse(r.server.calls.contains("auth/confirm/resend"))
    }

    @Test fun resendStartsACooldownThatCountsDown() = runTest {
        val r = rig({ login += notConfirmed })
        r.fill("ada@example.com")
        r.vm.submit()
        r.vm.resend()
        assertTrue(r.vm.state.value.confirm!!.resent)
        assertEquals(60, r.vm.state.value.confirm!!.cooldownSec)
        assertFalse(r.vm.state.value.confirm!!.canResend)
        r.vm.resend() // ignored during the cooldown
        assertEquals(1, r.server.calls.count { it == "auth/confirm/resend" })
        dispatcher.scheduler.advanceTimeBy(30_000); dispatcher.scheduler.runCurrent()
        assertEquals(30, r.vm.state.value.confirm!!.cooldownSec)
        dispatcher.scheduler.advanceTimeBy(30_000); dispatcher.scheduler.runCurrent()
        assertTrue(r.vm.state.value.confirm!!.canResend)
    }

    @Test fun recheckSignsInOnceConfirmedAndOnlyManualRecheckSaysStillWaiting() = runTest {
        var now = 10_000L
        val r = rig({ login += notConfirmed }, { now })
        r.fill("ada@example.com")
        r.vm.submit()
        // Silent check right after: too soon, no request.
        val before = r.server.calls.size
        r.vm.recheck(manual = false)
        assertEquals(before + 1, r.server.calls.size)
        now += 1_000
        r.vm.recheck(manual = false)
        assertEquals(before + 1, r.server.calls.size)
        assertFalse(r.vm.state.value.confirm!!.stillWaiting)
        r.vm.recheck(manual = true)
        assertTrue(r.vm.state.value.confirm!!.stillWaiting)
        r.server.login += ok
        r.server.login.removeFirst()
        r.vm.recheck(manual = true)
        assertEquals(SessionState.SignedIn("ada@example.com"), r.session.state.value)
        assertNull(r.vm.state.value.confirm)
    }

    @Test fun backToLoginDropsThePasswordButKeepsTheIdentifier() = runTest {
        val r = rig({ login += notConfirmed })
        r.fill("ada@example.com")
        r.vm.submit()
        r.vm.backToLogin()
        assertNull(r.vm.state.value.confirm)
        assertEquals("ada@example.com", r.vm.state.value.identifier)
        assertEquals("", r.vm.state.value.password)
    }

    @Test fun googleSignInSendsTheNonceItAskedGoogleForAndLoadsTheEmail() = runTest {
        val r = rig({ google += (HttpStatusCode.OK to """{"token":"gtok"}""") })
        var nonce = ""
        r.vm.signInWithGoogle { n -> nonce = n; GoogleResult.Token("jwt") }
        assertTrue(r.server.calls.containsAll(listOf("auth/google/id-token", "auth/me")))
        val body = r.server.calls.indexOf("auth/google/id-token")
        assertTrue(nonce.isNotEmpty() && body >= 0)
        assertEquals(Session("gtok", origin.origin, "g@example.com"), r.store.value.value)
    }

    @Test fun googleCancelIsSilentAndNoAccountIsAnErrorWithItsAttempt() = runTest {
        val r = rig({ google += (HttpStatusCode.OK to """{"token":"x"}""") })
        r.vm.signInWithGoogle { GoogleResult.Cancelled }
        assertNull(r.vm.state.value.error)
        assertEquals(Attempt.None, r.vm.state.value.busy)
        r.vm.signInWithGoogle { GoogleResult.NoAccount }
        assertEquals(LoginError.NoGoogleAccount, r.vm.state.value.error)
        assertEquals(Attempt.Google, r.vm.state.value.lastAttempt)
        assertTrue(r.server.calls.isEmpty())
    }

    @Test fun googleServerRefusalsMapToTheirErrors() = runTest {
        for ((status, error) in listOf(
            HttpStatusCode.Unauthorized to LoginError.GoogleRejected,
            HttpStatusCode.Conflict to LoginError.GoogleConflict,
            HttpStatusCode.ServiceUnavailable to LoginError.GoogleUnavailable,
        )) {
            val r = rig({ google += (status to "") })
            r.vm.signInWithGoogle { GoogleResult.Token("jwt") }
            assertEquals(error, r.vm.state.value.error)
        }
    }
}
