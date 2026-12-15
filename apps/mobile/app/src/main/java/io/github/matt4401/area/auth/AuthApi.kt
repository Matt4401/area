package io.github.matt4401.area.auth

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.get
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable

@Serializable
data class AuthUser(val id: String, val email: String, val username: String? = null)

/** What a sign-in call came to. Clients branch on the API's `code`, never on its text. */
sealed interface AuthOutcome {
    data class Success(val token: String, val email: String?) : AuthOutcome
    data object InvalidCredentials : AuthOutcome
    data object EmailNotConfirmed : AuthOutcome
    data object TooManyRequests : AuthOutcome
    /** Google refused or did not verify the token, or the server rejected it. */
    data object GoogleRejected : AuthOutcome
    /** An unconfirmed local account uses this Google email. */
    data object GoogleConflict : AuthOutcome
    data object GoogleUnavailable : AuthOutcome
    data object Offline : AuthOutcome
    data object ServerError : AuthOutcome
}

sealed interface ResendOutcome {
    data object Sent : ResendOutcome
    data object TooManyRequests : ResendOutcome
    data object Offline : ResendOutcome
}

@Serializable
private data class LoginBody(val identifier: String, val password: String, val client: String)
@Serializable
private data class LoginResponse(val user: AuthUser, val token: String? = null)
@Serializable
private data class IdTokenBody(val idToken: String, val nonce: String? = null)
@Serializable
private data class TokenResponse(val token: String)
@Serializable
private data class ResendBody(val email: String)
@Serializable
private data class Problem(val code: String? = null)

/** The `/api/auth` calls the mobile client uses. Every one goes through the shared client. */
class AuthApi(private val client: HttpClient) {
    suspend fun login(identifier: String, password: String): AuthOutcome = call {
        val response = client.post("auth/login") { json(LoginBody(identifier.trim(), password, client = "mobile")) }
        when {
            response.status == HttpStatusCode.OK -> {
                val body = response.body<LoginResponse>()
                body.token?.let { AuthOutcome.Success(it, body.user.email) } ?: AuthOutcome.ServerError
            }
            response.status == HttpStatusCode.Unauthorized -> AuthOutcome.InvalidCredentials
            response.status == HttpStatusCode.Forbidden && response.code() == "email_not_confirmed" -> AuthOutcome.EmailNotConfirmed
            response.status == HttpStatusCode.TooManyRequests -> AuthOutcome.TooManyRequests
            else -> AuthOutcome.ServerError
        }
    }

    suspend fun googleIdToken(idToken: String, nonce: String): AuthOutcome = call {
        val response = client.post("auth/google/id-token") { json(IdTokenBody(idToken, nonce)) }
        when (response.status) {
            HttpStatusCode.OK -> AuthOutcome.Success(response.body<TokenResponse>().token, email = null)
            HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden -> AuthOutcome.GoogleRejected
            HttpStatusCode.Conflict -> AuthOutcome.GoogleConflict
            HttpStatusCode.TooManyRequests -> AuthOutcome.TooManyRequests
            HttpStatusCode.ServiceUnavailable -> AuthOutcome.GoogleUnavailable
            else -> AuthOutcome.ServerError
        }
    }

    /** The account behind [token], or null when it cannot be read. */
    suspend fun me(token: String): AuthUser? = try {
        val response = client.get("auth/me") { header(HttpHeaders.Authorization, "Bearer $token") }
        if (response.status == HttpStatusCode.OK) response.body<AuthUser>() else null
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    /** Ends the session on the server. Best effort: the caller forgets the token either way. */
    suspend fun logout(token: String) {
        try {
            client.post("auth/logout") { header(HttpHeaders.Authorization, "Bearer $token") }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }
    }

    suspend fun resendConfirmation(email: String): ResendOutcome = try {
        val response = client.post("auth/confirm/resend") { json(ResendBody(email.trim())) }
        if (response.status == HttpStatusCode.TooManyRequests) ResendOutcome.TooManyRequests else ResendOutcome.Sent
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        ResendOutcome.Offline
    }

    private suspend fun call(block: suspend () -> AuthOutcome): AuthOutcome = try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        AuthOutcome.Offline
    }

    private suspend fun HttpResponse.code(): String? = try {
        body<Problem>().code
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    private inline fun <reified T> io.ktor.client.request.HttpRequestBuilder.json(body: T) {
        contentType(ContentType.Application.Json)
        setBody(body)
    }
}
