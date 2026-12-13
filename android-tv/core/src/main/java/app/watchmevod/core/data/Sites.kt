// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import java.net.URI
import java.security.MessageDigest
import java.security.SecureRandom

/*
 * Własne strony (kafelek „+”) – te same zasady co desktop/src/main/sites.js:
 * adres bez schematu dostaje https://, tylko http(s), bez loginu w adresie, host z kropką;
 * nazwa z adresu, kolor z palety po SHA-1 nazwy hosta, id „site-” + 10 znaków hex.
 */
object Sites {
    const val MAX_SITES = 50
    const val MAX_NAME = 40
    private val PALETTE = listOf("#7C4DFF", "#00A8E1", "#E50914", "#1DB954", "#F47521", "#E6007E", "#0B3D91", "#FFB300", "#00897B", "#8E24AA")
    private val random = SecureRandom()

    fun normalizeUrl(text: String): String? {
        var t = text.trim()
        if (t.isEmpty() || t.any(Char::isWhitespace)) return null
        if (!Regex("^[a-zA-Z][a-zA-Z0-9+.-]*:").containsMatchIn(t)) t = "https://$t"
        return runCatching {
            val u = URI(t)
            val scheme = u.scheme?.lowercase()
            val host = u.host?.lowercase()
            if ((scheme != "https" && scheme != "http") || host.isNullOrEmpty() || u.rawUserInfo != null) return null
            if (!host.contains('.') && host != "localhost") return null
            // Jak WHATWG URL w przeglądarce: małe litery schematu i hosta, „/” jako pusta ścieżka.
            val port = if (u.port != -1) ":${u.port}" else ""
            val path = u.rawPath?.takeIf { it.isNotEmpty() } ?: "/"
            val query = u.rawQuery?.let { "?$it" } ?: ""
            val frag = u.rawFragment?.let { "#$it" } ?: ""
            "$scheme://$host$port$path$query$frag"
        }.getOrNull()
    }

    fun hostOf(url: String): String = runCatching { URI(url).host.orEmpty() }.getOrDefault("")

    /** www.example.com → Example */
    fun nameFromUrl(url: String): String {
        val host = hostOf(url).removePrefix("www.")
        val parts = host.split('.')
        val main = parts.getOrNull(parts.size - 2)?.takeIf { it.isNotEmpty() } ?: host
        return main.replaceFirstChar { it.uppercase() }
    }

    fun colorFor(url: String): String {
        val b = MessageDigest.getInstance("SHA-1").digest(hostOf(url).toByteArray())[0].toInt() and 0xff
        return PALETTE[b % PALETTE.size]
    }

    fun cleanName(name: String): String = name.filter { it >= ' ' && it != '\u007f' }.trim().take(MAX_NAME)

    fun newId(): String = "site-" + ByteArray(5).also(random::nextBytes).joinToString("") { "%02x".format(it) }

    /** Błąd jako klucz (bad_url, exists, too_many) albo null, gdy można zapisać. */
    fun check(url: String?, others: List<Service>): String? = when {
        url == null -> "bad_url"
        others.any { it.home == url } -> "exists"
        others.size >= MAX_SITES -> "too_many"
        else -> null
    }
}
