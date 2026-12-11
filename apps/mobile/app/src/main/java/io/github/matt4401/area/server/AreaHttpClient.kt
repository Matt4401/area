package io.github.matt4401.area.server

import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.defaultRequest
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json

/**
 * The one HTTP client of the app. Relative requests resolve against the saved server address;
 * absolute URLs (used to check a candidate address) are left untouched.
 */
fun areaHttpClient(engine: HttpClientEngine, address: () -> String?): HttpClient = HttpClient(engine) {
    install(ContentNegotiation) { json(Json { ignoreUnknownKeys = true }) }
    install(HttpTimeout) {
        connectTimeoutMillis = 5_000
        requestTimeoutMillis = 10_000
    }
    defaultRequest { address()?.let { url("$it/api/") } }
}
