package io.github.matt4401.area.server

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.http.Url
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

sealed interface CheckResult {
    /** [origin] is where the server actually answered: the requested one, or its https upgrade. */
    data class Ok(val version: String?, val origin: String) : CheckResult
    data object Unreachable : CheckResult
    data object NotArea : CheckResult
}

@Serializable
private data class Health(val status: String, val version: String? = null)

/** Confirms an origin answers like an AREA core: `GET <origin>/api/ping` returns a health status
 * (and, when the server reports one, its version). [onReached] fires once the server answered at all. */
class ServerChecker(private val client: HttpClient) {
    suspend fun check(origin: String, onReached: () -> Unit = {}): CheckResult {
        val response = try {
            client.get("$origin/api/ping")
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return CheckResult.Unreachable
        }
        onReached()
        if (!response.status.isSuccess()) return CheckResult.NotArea
        val health = try {
            response.body<Health>()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return CheckResult.NotArea
        }
        return if (health.status in HEALTH_STATUSES) CheckResult.Ok(health.version, answeredOrigin(origin, response.call.request.url)) else CheckResult.NotArea
    }

    /**
     * A server that upgrades http to https answers a GET fine (the client follows the redirect) but not a POST,
     * and a password must never go out over http. So the saved origin is the one that answered. A redirect to
     * another host is not trusted: the requested origin stays.
     */
    private fun answeredOrigin(requested: String, url: Url): String {
        val asked = runCatching { Url(requested) }.getOrNull() ?: return requested
        if (!url.host.equals(asked.host, ignoreCase = true)) return requested
        val port = if (url.port == url.protocol.defaultPort) "" else ":${url.port}"
        return "${url.protocol.name}://${url.host}$port"
    }

    private companion object {
        val HEALTH_STATUSES = setOf("ok", "degraded")
    }
}
