package io.github.matt4401.area.ui

import io.github.matt4401.area.server.AddressState
import io.github.matt4401.area.server.SavedServer
import io.github.matt4401.area.server.ServerAddressRepository
import io.github.matt4401.area.server.ServerAddressStore
import io.github.matt4401.area.server.ServerChecker
import io.github.matt4401.area.server.areaHttpClient
import io.github.matt4401.area.ui.server.ServerError
import io.github.matt4401.area.ui.server.ServerSetupViewModel
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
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
class ServerSetupViewModelTest {
    private class FakeStore(initial: SavedServer? = null) : ServerAddressStore {
        val value = MutableStateFlow(initial)
        override val server = value
        override suspend fun save(server: SavedServer) { value.value = server }
    }

    private val old = SavedServer("https://old.example.com", "1.0.0", 1L)
    private val dispatcher = UnconfinedTestDispatcher()

    @Before fun setUp() = Dispatchers.setMain(dispatcher)
    @After fun tearDown() = Dispatchers.resetMain()

    private fun TestScope.viewModel(
        store: FakeStore,
        current: SavedServer? = null,
        status: HttpStatusCode = HttpStatusCode.OK,
        body: String = """{"status":"ok","version":"1.4.2"}""",
        allowHttp: Boolean = false,
    ): ServerSetupViewModel {
        val engine = MockEngine.create {
            dispatcher = Dispatchers.Unconfined
            addHandler { respond(body, status, headersOf(HttpHeaders.ContentType, "application/json")) }
        }
        val client = areaHttpClient(engine) { null }
        return ServerSetupViewModel(ServerAddressRepository(store, backgroundScope), ServerChecker(client), allowHttp, current, clock = { 42L }, minStepMs = 0)
    }

    @Test fun `first launch saves a reachable AREA server and shows it as connected`() = runTest(dispatcher) {
        val store = FakeStore()
        val vm = viewModel(store)
        vm.onInput("https://area.example.com")
        vm.submit()
        advanceUntilIdle()
        val expected = SavedServer("https://area.example.com", "1.4.2", 42L)
        assertEquals(expected, store.value.value)
        assertEquals(expected, vm.state.value.connected)
        assertFalse(vm.state.value.checking)
    }

    @Test fun `does not save a server that is not AREA`() = runTest(dispatcher) {
        val store = FakeStore()
        val vm = viewModel(store, status = HttpStatusCode.NotFound, body = "")
        vm.onInput("https://google.com")
        vm.submit()
        advanceUntilIdle()
        assertEquals(ServerError.NotArea, vm.state.value.error)
        assertNull(store.value.value)
        assertNull(vm.state.value.connected)
    }

    @Test fun `refuses http and never calls the network`() = runTest(dispatcher) {
        val store = FakeStore()
        val vm = viewModel(store)
        vm.onInput("http://area.local")
        vm.submit()
        advanceUntilIdle()
        assertEquals(ServerError.Insecure, vm.state.value.error)
        assertNull(store.value.value)
    }

    @Test fun `typing clears the error and a blank input cannot be submitted`() = runTest(dispatcher) {
        val vm = viewModel(FakeStore())
        assertFalse(vm.state.value.canSubmit)
        vm.onInput("nope nope")
        vm.submit()
        advanceUntilIdle()
        assertEquals(ServerError.Invalid, vm.state.value.error)
        vm.onInput("nope")
        assertNull(vm.state.value.error)
    }

    @Test fun `using another address after connecting goes back to the form`() = runTest(dispatcher) {
        val vm = viewModel(FakeStore())
        vm.onInput("https://area.example.com")
        vm.submit()
        advanceUntilIdle()
        vm.editAgain()
        assertNull(vm.state.value.connected)
    }

    @Test fun `changing server asks to confirm before checking or saving`() = runTest(dispatcher) {
        val store = FakeStore(old)
        val vm = viewModel(store, current = old)
        vm.onInput("https://new.example.com")
        vm.submit()
        advanceUntilIdle()
        assertEquals("https://new.example.com", vm.state.value.pendingSwitch)
        assertEquals(old, store.value.value)
        vm.confirmSwitch()
        advanceUntilIdle()
        assertEquals("https://new.example.com", store.value.value?.origin)
        assertEquals("https://new.example.com", vm.state.value.connected?.origin)
        assertNull(vm.state.value.pendingSwitch)
    }

    @Test fun `declining the switch keeps the current server`() = runTest(dispatcher) {
        val store = FakeStore(old)
        val vm = viewModel(store, current = old)
        vm.onInput("https://new.example.com")
        vm.submit()
        vm.dismissSwitch()
        advanceUntilIdle()
        assertEquals(old, store.value.value)
        assertNull(vm.state.value.connected)
    }

    @Test fun `re-entering the current address needs no confirmation`() = runTest(dispatcher) {
        val store = FakeStore(old)
        val vm = viewModel(store, current = old)
        vm.onInput("https://old.example.com")
        vm.submit()
        advanceUntilIdle()
        assertNull(vm.state.value.pendingSwitch)
        assertEquals(42L, store.value.value?.checkedAt)
    }

    @Test fun `a failed check while changing leaves the old server saved`() = runTest(dispatcher) {
        val store = FakeStore(old)
        val vm = viewModel(store, current = old, status = HttpStatusCode.BadGateway, body = "")
        vm.onInput("https://new.example.com")
        vm.submit()
        vm.confirmSwitch()
        advanceUntilIdle()
        assertEquals(ServerError.NotArea, vm.state.value.error)
        assertEquals(old, store.value.value)
    }

    @Test fun `repository exposes the saved server`() = runTest(dispatcher) {
        val store = FakeStore()
        val repo = ServerAddressRepository(store, backgroundScope)
        advanceUntilIdle()
        assertEquals(AddressState.Unset, repo.state.value)
        repo.save(SavedServer("https://a.b", null, 1L))
        advanceUntilIdle()
        assertEquals("https://a.b", repo.currentOrigin)
        assertEquals("a.b", (repo.state.value as AddressState.Set).server.host)
    }

    @Test fun `refresh updates the saved version and checked time`() = runTest(dispatcher) {
        val store = FakeStore(old)
        val vm = viewModel(store, current = old)
        vm.refresh()
        advanceUntilIdle()
        assertEquals(SavedServer(old.origin, "1.4.2", 42L), store.value.value)
        assertFalse(vm.state.value.refreshing)
        assertFalse(vm.state.value.refreshFailed)
    }

    @Test fun `failed refresh keeps the saved server and flags the failure`() = runTest(dispatcher) {
        val store = FakeStore(old)
        val vm = viewModel(store, current = old, status = HttpStatusCode.NotFound, body = "")
        vm.refresh()
        advanceUntilIdle()
        assertEquals(old, store.value.value)
        assertFalse(vm.state.value.refreshing)
        assertTrue(vm.state.value.refreshFailed)
    }

    @Test fun `refresh does nothing without a saved server`() = runTest(dispatcher) {
        val vm = viewModel(FakeStore())
        vm.refresh()
        advanceUntilIdle()
        assertFalse(vm.state.value.refreshing)
        assertFalse(vm.state.value.refreshFailed)
    }
}
