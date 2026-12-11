package io.github.matt4401.area.server

import java.net.URI
import java.net.URISyntaxException

sealed interface AddressParse {
    /** [origin] is `scheme://host[:port]`, without trailing slash or path. */
    data class Valid(val origin: String) : AddressParse
    data object Invalid : AddressParse
    data object InsecureScheme : AddressParse
}

/**
 * Turns what the user typed into a server origin. The app appends `/api` itself, so paths,
 * queries and credentials are refused. A missing scheme defaults to https (http in debug builds, where cleartext is allowed, so `localhost:8080` works).
 */
fun parseServerAddress(raw: String, allowHttp: Boolean): AddressParse {
    val text = raw.trim()
    if (text.isEmpty() || text.any { it.isWhitespace() }) return AddressParse.Invalid
    val withScheme = if ("://" in text) text else (if (allowHttp) "http://" else "https://") + text
    val uri = try {
        URI(withScheme)
    } catch (_: URISyntaxException) {
        return AddressParse.Invalid
    }
    val scheme = uri.scheme?.lowercase()
    val host = uri.host?.lowercase()
    val hasExtras = uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null ||
        !(uri.rawPath.isNullOrEmpty() || uri.rawPath == "/")
    return when {
        host.isNullOrEmpty() || hasExtras || (scheme != "http" && scheme != "https") -> AddressParse.Invalid
        scheme == "http" && !allowHttp -> AddressParse.InsecureScheme
        else -> AddressParse.Valid(buildString {
            append(scheme).append("://")
            append(if (':' in host) "[$host]" else host)
            if (uri.port != -1) append(':').append(uri.port)
        })
    }
}
