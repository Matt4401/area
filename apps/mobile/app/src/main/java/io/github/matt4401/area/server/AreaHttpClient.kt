package io.github.matt4401.area.server

import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.HttpCallValidator
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.header
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json

/**
 * The one HTTP client of the app. Relative requests resolve against the saved server address;
 * absolute URLs (used to check a candidate address) are left untouched.
 *
 * With a [token], every request carries it as a Bearer token. A 401 on such a request means the session
 * is gone (revoked or expired), so [onUnauthorized] fires.
 */
fun areaHttpClient(
    engine: HttpClientEngine,
    token: () -> String? = { null },
    onUnauthorized: () -> Unit = {},
    address: () -> String?,
): HttpClient = HttpClient(engine) {
    install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
    install(HttpTimeout) {
        connectTimeoutMillis = 5_000
        requestTimeoutMillis = 10_000
    }
    install(HttpCallValidator) {
        validateResponse { response ->
            val sentBearer = response.call.request.headers[HttpHeaders.Authorization] != null
            if (sentBearer && response.status == HttpStatusCode.Unauthorized) onUnauthorized()
        }
    }
    defaultRequest {
        address()?.let { url("$it/api/") }
        // An explicit Authorization header on the call (sign-in checks, logout) wins over the stored token.
        if (!headers.contains(HttpHeaders.Authorization)) token()?.let { header(HttpHeaders.Authorization, "Bearer $it") }
    }
}
