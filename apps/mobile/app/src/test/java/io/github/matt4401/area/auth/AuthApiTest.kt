package io.github.matt4401.area.auth

import io.github.matt4401.area.server.areaHttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AuthApiTest {
    private val json = headersOf(HttpHeaders.ContentType, "application/problem+json")
    private val user = """{"id":"0b0c9d1e-0000-4000-8000-000000000000","email":"ada@example.com","username":"ada","providers":["credential"]}"""

    private fun api(onUnauthorized: () -> Unit = {}, token: String? = null, handler: suspend MockRequestHandleScope.(io.ktor.client.request.HttpRequestData) -> io.ktor.client.request.HttpResponseData): AuthApi =
        AuthApi(areaHttpClient(MockEngine.create { dispatcher = Dispatchers.Unconfined; addHandler(handler) }, { token }, onUnauthorized) { "https://area.test" })

    private fun MockRequestHandleScope.problem(status: HttpStatusCode, code: String) =
        respond("""{"type":"about:blank","title":"x","status":${status.value},"code":"$code"}""", status, json)

    @Test fun loginSendsMobileClientAndReturnsToken() = runBlocking {
        var body = ""
        val outcome = api { request ->
            assertEquals("https://area.test/api/auth/login", request.url.toString())
            body = String(request.body.toByteArray())
            respond("""{"user":$user,"token":"t0k"}""", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }.login(" ada ", "secret")
        assertEquals(AuthOutcome.Success("t0k", "ada@example.com"), outcome)
        assertTrue(body.contains("\"client\":\"mobile\"") && body.contains("\"identifier\":\"ada\""))
    }

    @Test fun loginMapsErrorsByCode() = runBlocking {
        assertEquals(AuthOutcome.InvalidCredentials, api { problem(HttpStatusCode.Unauthorized, "invalid_credentials") }.login("a", "b"))
        assertEquals(AuthOutcome.EmailNotConfirmed, api { problem(HttpStatusCode.Forbidden, "email_not_confirmed") }.login("a", "b"))
        assertEquals(AuthOutcome.ServerError, api { problem(HttpStatusCode.Forbidden, "something_else") }.login("a", "b"))
        assertEquals(AuthOutcome.TooManyRequests, api { problem(HttpStatusCode.TooManyRequests, "too_many_requests") }.login("a", "b"))
        assertEquals(AuthOutcome.ServerError, api { respond("", HttpStatusCode.InternalServerError) }.login("a", "b"))
    }

    @Test fun networkFailureIsOffline() = runBlocking {
        assertEquals(AuthOutcome.Offline, api { throw java.io.IOException("down") }.login("a", "b"))
    }

    @Test fun googleSendsTokenAndNonce() = runBlocking {
        var body = ""
        val outcome = api { request ->
            body = String(request.body.toByteArray())
            respond("""{"token":"g-token"}""", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }.googleIdToken("jwt", "n1")
        assertEquals(AuthOutcome.Success("g-token", null), outcome)
        assertTrue(body.contains("\"idToken\":\"jwt\"") && body.contains("\"nonce\":\"n1\""))
    }

    @Test fun googleMapsStatuses() = runBlocking {
        fun outcome(status: HttpStatusCode) = runBlocking { api { respond("", status) }.googleIdToken("j", "n") }
        assertEquals(AuthOutcome.GoogleRejected, outcome(HttpStatusCode.Unauthorized))
        assertEquals(AuthOutcome.GoogleRejected, outcome(HttpStatusCode.Forbidden))
        assertEquals(AuthOutcome.GoogleConflict, outcome(HttpStatusCode.Conflict))
        assertEquals(AuthOutcome.GoogleUnavailable, outcome(HttpStatusCode.ServiceUnavailable))
        assertEquals(AuthOutcome.TooManyRequests, outcome(HttpStatusCode.TooManyRequests))
    }

    @Test fun meSendsTheGivenTokenAndLogoutDoesToo() = runBlocking {
        val seen = mutableListOf<String?>()
        val api = api { request ->
            seen += request.headers[HttpHeaders.Authorization]
            if (request.url.encodedPath.endsWith("/me")) respond(user, HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json")) else respond("", HttpStatusCode.NoContent)
        }
        assertEquals("ada@example.com", api.me("abc")?.email)
        api.logout("abc")
        assertEquals(listOf<String?>("Bearer abc", "Bearer abc"), seen)
    }

    @Test fun resendDistinguishesLimitAndOffline() = runBlocking {
        assertEquals(ResendOutcome.Sent, api { respond("", HttpStatusCode.Accepted) }.resendConfirmation("a@b.c"))
        assertEquals(ResendOutcome.TooManyRequests, api { respond("", HttpStatusCode.TooManyRequests) }.resendConfirmation("a@b.c"))
        assertEquals(ResendOutcome.Offline, api { throw java.io.IOException() }.resendConfirmation("a@b.c"))
    }

    @Test fun clientAddsStoredTokenAndReportsA401() = runBlocking {
        var unauthorized = 0
        val withToken = api({ unauthorized++ }, token = "stored") { request ->
            assertEquals("Bearer stored", request.headers[HttpHeaders.Authorization])
            respond("", HttpStatusCode.Unauthorized)
        }
        withToken.me("stored") // explicit header present, 401 -> session gone
        assertEquals(1, unauthorized)
        // A wrong password is a 401 too, but it carries no token, so it must not end a session.
        val anonymous = api({ unauthorized++ }) { problem(HttpStatusCode.Unauthorized, "invalid_credentials") }
        anonymous.login("a", "b")
        assertEquals(1, unauthorized)
    }
}
