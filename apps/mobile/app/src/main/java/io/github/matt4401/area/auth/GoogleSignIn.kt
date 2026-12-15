package io.github.matt4401.area.auth

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CancellationException

sealed interface GoogleResult {
    data class Token(val idToken: String) : GoogleResult
    /** The user closed the Google sheet. */
    data object Cancelled : GoogleResult
    /** No Google account on the device. */
    data object NoAccount : GoogleResult
    data object Failed : GoogleResult
}

/** Asks Credential Manager for a Google ID token. [context] must be an Activity: it hosts the account sheet. */
suspend fun fetchGoogleIdToken(context: Context, webClientId: String, nonce: String): GoogleResult {
    val option = GetGoogleIdOption.Builder()
        .setServerClientId(webClientId)
        .setFilterByAuthorizedAccounts(false)
        .setNonce(nonce)
        .build()
    return try {
        val result = CredentialManager.create(context).getCredential(context, GetCredentialRequest.Builder().addCredentialOption(option).build())
        val credential = result.credential
        if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            GoogleResult.Token(GoogleIdTokenCredential.createFrom(credential.data).idToken)
        } else {
            GoogleResult.Failed
        }
    } catch (_: GetCredentialCancellationException) {
        GoogleResult.Cancelled
    } catch (_: NoCredentialException) {
        GoogleResult.NoAccount
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        GoogleResult.Failed
    }
}
