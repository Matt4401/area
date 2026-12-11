package io.github.matt4401.area.server

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

sealed interface CheckResult {
    data class Ok(val version: String?) : CheckResult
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
        return if (health.status in HEALTH_STATUSES) CheckResult.Ok(health.version) else CheckResult.NotArea
    }

    private companion object {
        val HEALTH_STATUSES = setOf("ok", "degraded")
    }
}
