package io.github.matt4401.area.auth

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Encrypts a string with a key that never leaves the device. */
interface TextCipher {
    fun encrypt(plain: String): String
    /** Null when [encrypted] cannot be read (corrupt, or its key was lost). */
    fun decrypt(encrypted: String): String?
}

/** AES-256-GCM with a non-exportable Android Keystore key. Output is `base64(iv):base64(cipherText)`. */
class KeystoreTextCipher(private val alias: String = "area_session_key") : TextCipher {
    private fun key(): SecretKey {
        val store = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE).run {
            init(
                KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
            generateKey()
        }
    }

    override fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, key()) }
        val bytes = cipher.doFinal(plain.toByteArray())
        return b64(cipher.iv) + ":" + b64(bytes)
    }

    override fun decrypt(encrypted: String): String? = try {
        val (iv, bytes) = encrypted.split(":").map { Base64.decode(it, Base64.NO_WRAP) }
        val cipher = Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv)) }
        String(cipher.doFinal(bytes))
    } catch (_: Exception) {
        null
    }

    private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

    private companion object {
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}

/** Keeps the session in its own DataStore file (excluded from backup), encrypted with [cipher]. */
class DataStoreSessionStore(private val dataStore: DataStore<Preferences>, private val cipher: TextCipher) : SessionStore {
    override val session: Flow<Session?> = dataStore.data.map { prefs ->
        prefs[SESSION]?.let(cipher::decrypt)?.let { runCatching { Json.decodeFromString<Session>(it) }.getOrNull() }
    }

    override suspend fun save(session: Session) {
        dataStore.edit { it[SESSION] = cipher.encrypt(Json.encodeToString(Session.serializer(), session)) }
    }

    override suspend fun clear() {
        dataStore.edit { it.remove(SESSION) }
    }

    private companion object {
        val SESSION = stringPreferencesKey("session")
    }
}
