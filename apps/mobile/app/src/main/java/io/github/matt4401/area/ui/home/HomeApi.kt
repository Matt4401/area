package io.github.matt4401.area.ui.home

// TODO(hotfix, #336): quick and dirty. Rewrite on top of the generated API client with a proper data layer.

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.patch
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

@Serializable
data class WorkflowItem(val id: String, val name: String, val enabled: Boolean)

/** [status] is `running`, `succeeded` or `failed`. */
@Serializable
data class RunItem(val id: String, val workflowId: String, val workflowName: String? = null, val status: String, val startedAt: String? = null)

@Serializable
private data class EnabledBody(val enabled: Boolean)

/** Null means the call failed (offline, 5xx, ...). */
class HomeApi(private val client: HttpClient) {
    suspend fun workflows(): List<WorkflowItem>? = safe { client.get("workflows").takeIf { it.status == HttpStatusCode.OK }?.body() }

    suspend fun setEnabled(id: String, enabled: Boolean): Boolean = safe {
        client.patch("workflows/$id") { contentType(ContentType.Application.Json); setBody(EnabledBody(enabled)) }
            .status == HttpStatusCode.OK
    } ?: false

    /** Core does not serve `GET /api/runs` yet: a 404 comes back as an empty list. */
    suspend fun runs(): List<RunItem>? = safe {
        val response = client.get("runs")
        when (response.status) {
            HttpStatusCode.OK -> response.body<List<RunItem>>()
            HttpStatusCode.NotFound -> emptyList()
            else -> null
        }
    }

    private suspend fun <T> safe(block: suspend () -> T?): T? = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }
}
