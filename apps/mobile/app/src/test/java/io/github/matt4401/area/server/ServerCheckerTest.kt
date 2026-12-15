package io.github.matt4401.area.server

import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.request.get
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException

class ServerCheckerTest {
    private val json = headersOf(HttpHeaders.ContentType, "application/json")

    private fun checker(handler: suspend io.ktor.client.engine.mock.MockRequestHandleScope.(io.ktor.client.request.HttpRequestData) -> io.ktor.client.request.HttpResponseData) =
        ServerChecker(areaHttpClient(MockEngine.create { dispatcher = Dispatchers.Unconfined; addHandler(handler) }) { null })

    @Test fun `ok when core answers on api ping`() = runTest {
        var url = ""
        val result = checker { url = it.url.toString(); respond("""{"status":"ok"}""", headers = json) }
            .check("https://area.example.com")
        assertEquals(CheckResult.Ok(null, "https://area.example.com"), result)
        assertEquals("https://area.example.com/api/ping", url)
    }

    @Test fun `degraded still counts as an AREA server`() = runTest {
        assertEquals(CheckResult.Ok(null, "https://a.b"), checker { respond("""{"status":"degraded"}""", headers = json) }.check("https://a.b"))
    }

    @Test fun `not an AREA server on an error status, wrong body or wrong status value`() = runTest {
        assertEquals(CheckResult.NotArea, checker { respond("", HttpStatusCode.NotFound) }.check("https://a.b"))
        assertEquals(CheckResult.NotArea, checker { respond("<html></html>", headers = headersOf(HttpHeaders.ContentType, "text/html")) }.check("https://a.b"))
        assertEquals(CheckResult.NotArea, checker { respond("""{"status":"banana"}""", headers = json) }.check("https://a.b"))
    }

    @Test fun `reports the server version when it sends one and signals once reached`() = runTest {
        var reached = 0
        val result = checker { respond("""{"status":"ok","version":"1.4.2"}""", headers = json) }
            .check("https://a.b") { reached++ }
        assertEquals(CheckResult.Ok("1.4.2", "https://a.b"), result)
        assertEquals(1, reached)
    }

    @Test fun `unreachable when the connection fails`() = runTest {
        assertEquals(CheckResult.Unreachable, checker { throw IOException("down") }.check("https://a.b"))
    }

    @Test fun `client resolves relative calls against the saved address`() = runTest {
        var url = ""
        val client = areaHttpClient(MockEngine.create { dispatcher = Dispatchers.Unconfined; addHandler { url = it.url.toString(); respond("{}") } }) { "https://saved.example.com" }
        client.get("workflows")
        assertEquals("https://saved.example.com/api/workflows", url)
    }

    @Test fun `an http to https upgrade is kept as the answering origin`() = runTest {
        val result = checker {
            if (it.url.protocol.name == "http") respond("", HttpStatusCode.TemporaryRedirect, headersOf(HttpHeaders.Location, "https://a.b/api/ping"))
            else respond("""{"status":"ok"}""", headers = json)
        }.check("http://a.b")
        assertEquals(CheckResult.Ok(null, "https://a.b"), result)
    }

    @Test fun `a redirect to another host is not trusted`() = runTest {
        val result = checker {
            if (it.url.host == "a.b") respond("", HttpStatusCode.Found, headersOf(HttpHeaders.Location, "https://evil.test/api/ping"))
            else respond("""{"status":"ok"}""", headers = json)
        }.check("http://a.b")
        assertEquals(CheckResult.Ok(null, "http://a.b"), result)
    }
}
