// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Serwis ze wspólnej listy shared/services.json (ta sama co w wersji na komputer). */
@Serializable
data class Service(
    val id: String,
    val name: String,
    val color: String = "#444444",
    val drm: Boolean = false,
    val home: String? = null,
    val searchUrl: String? = null,
    val justwatch: List<String> = emptyList(),
    val match: List<String> = emptyList(),
    val logoUrl: String? = null,
    val needsUrl: Boolean = false,
    val android: AndroidApp = AndroidApp(),
    /** Własna strona użytkownika (kafelek „+” na komputerze): otwiera się w przeglądarce. */
    val custom: Boolean = false,
    /** Własna strona z komputera połączonego bez serwera (GET /v1/sites): tylko do odczytu, zmienia się na komputerze. */
    val fromPc: Boolean = false,
) {
    /** Wyrażenia z „match” – nazwy dostawców z JustWatch i nazwy aplikacji na urządzeniu. */
    val matchers: List<Regex> by lazy { match.mapNotNull { runCatching { Regex(it, RegexOption.IGNORE_CASE) }.getOrNull() } }

    /** Kolor marki jako ARGB (do tła kafelka). */
    val argb: Long
        get() = runCatching { 0xFF000000 or color.removePrefix("#").toLong(16) }.getOrDefault(0xFF444444)
}

@Serializable
data class AndroidApp(
    /** Pakiety aplikacji na Android TV. */
    val packages: List<String> = emptyList(),
    val verified: Boolean = false,
    /** Pakiety aplikacji na telefon (nie zawsze te same co na TV). */
    val phone: List<String> = emptyList(),
)

@Serializable
private data class ServicesFile(val services: List<Service>)

object Services {
    private val json = Json { ignoreUnknownKeys = true }

    fun parse(text: String): List<Service> = json.decodeFromString<ServicesFile>(text).services

    /** Adres wyszukiwania w serwisie (null, gdy serwis go nie ma). */
    fun searchUrl(service: Service, query: String): String? {
        val template = service.searchUrl ?: return null
        val home = service.home ?: return null
        val q = java.net.URLEncoder.encode(query.trim(), "UTF-8").replace("+", "%20")
        return template.replace("{home}", home.trimEnd('/')).replace("{q}", q)
    }
}
