// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import app.watchmevod.core.tr

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** Stan wymieniany z komputerem (shared/sync-protocol.md, wersja 1). */
@Serializable
data class SyncState(
    val version: Int = 1,
    val updatedAt: Long = 0,
    val myPlatforms: List<String> = emptyList(),
    val region: String = "PL",
    val language: String = "pl-PL",
    /** „Oglądaj dalej”: najwyżej tyle pozycji z jednego serwisu (1–5). */
    val continuePerService: Int = 3,
)

/** Pozycja „oglądaj dalej” z komputera (GET /v1/continue). */
@Serializable
data class ContinueItem(
    val key: String,
    val serviceId: String,
    val title: String? = null,
    val subtitle: String? = null,
    val image: String? = null,
    val url: String,
    val progress: Double? = null,
    val updatedAt: Long = 0,
)

@Serializable
data class ContinueList(val items: List<ContinueItem> = emptyList())

@Serializable
data class SiteList(val items: List<LocalSites.Site> = emptyList())

@Serializable
data class PcInfo(val app: String = "", val version: String = "", val host: String = "", val protocol: Int = 0)

@Serializable
private data class PairRequest(val code: String, val deviceName: String)

@Serializable
private data class PairResponse(val token: String, val state: SyncState)

@Serializable
private data class ErrorResponse(val error: String = "")

class SyncException(message: String, val unauthorized: Boolean = false, val notFound: Boolean = false) : Exception(message)

class SyncClient(private val http: OkHttpClient) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    suspend fun info(host: String, port: Int): PcInfo = call(host, port, "/v1/info", null, null) { json.decodeFromString(it) }

    /** Parowanie kodem z komputera; zwraca token i stan komputera. */
    suspend fun pair(host: String, port: Int, code: String, deviceName: String): Pair<String, SyncState> {
        val body = json.encodeToString(PairRequest.serializer(), PairRequest(code.trim(), deviceName))
        val r: PairResponse = call(host, port, "/v1/pair", "POST", body) { json.decodeFromString(it) }
        return r.token to r.state
    }

    suspend fun getState(link: SyncLink): SyncState =
        call(link.host, link.port, "/v1/state", null, null, link.token) { json.decodeFromString(it) }

    /** Wysyła stan telewizora / telefonu; komputer przyjmie go, jeśli jest nowszy, i zawsze odsyła swój aktualny. */
    suspend fun putState(link: SyncLink, state: SyncState): SyncState =
        call(link.host, link.port, "/v1/state", "PUT", json.encodeToString(SyncState.serializer(), state), link.token) {
            json.decodeFromString(it)
        }

    /** Lista „oglądaj dalej”. Starszy komputer (404) – pusta lista. Tylko adresy https. */
    suspend fun getContinue(link: SyncLink): List<ContinueItem> = try {
        call(link.host, link.port, "/v1/continue", null, null, link.token) { parseContinue(it) }
    } catch (e: SyncException) {
        if (e.notFound) emptyList() else throw e
    }

    /** Własne strony z komputera (GET /v1/sites). Starszy komputer (404) – null (nie zmieniamy kopii). */
    suspend fun getSites(link: SyncLink): List<LocalSites.Site>? = try {
        call(link.host, link.port, "/v1/sites", null, null, link.token) { parseSites(it) }
    } catch (e: SyncException) {
        if (e.notFound) null else throw e
    }

    fun parseSites(text: String): List<LocalSites.Site> =
        json.decodeFromString(SiteList.serializer(), text).items
            .filter { Regex("^site-[a-z0-9]{6,16}$").matches(it.id) && (it.url.startsWith("https://") || it.url.startsWith("http://")) && it.name.isNotBlank() }
            .map { s ->
                s.copy(
                    name = s.name.trim().take(Sites.MAX_NAME),
                    color = s.color.takeIf { Regex("^#[0-9A-Fa-f]{6}$").matches(it) } ?: "#7C4DFF",
                    icon = s.icon?.takeIf { (it.startsWith("https://") || it.startsWith("http://")) && it.length <= 600 },
                )
            }
            .take(Sites.MAX_SITES)

    fun parseContinue(text: String): List<ContinueItem> =
        json.decodeFromString(ContinueList.serializer(), text).items
            .filter { it.url.startsWith("https://") }
            .map { if (it.image?.startsWith("https://") == false) it.copy(image = null) else it }
            .take(30)

    fun encodeContinue(items: List<ContinueItem>): String = json.encodeToString(ContinueList.serializer(), ContinueList(items))

    private suspend fun <T> call(
        host: String, port: Int, path: String, method: String?, body: String?, token: String? = null, parse: (String) -> T,
    ): T = withContext(Dispatchers.IO) {
        val url = "http://${hostForUrl(host)}:$port$path"
        val b = Request.Builder().url(url)
        if (token != null) b.header("Authorization", "Bearer $token")
        if (method != null) b.method(method, (body ?: "{}").toRequestBody(jsonType))
        try {
            http.newCall(b.build()).execute().use { res ->
                val text = res.body.string()
                when {
                    res.isSuccessful -> try {
                        parse(text)
                    } catch (e: SyncException) {
                        throw e
                    } catch (_: Exception) {
                        throw SyncException(tr("The computer answered with error {code}.", "code" to "JSON"))
                    }
                    res.code == 401 -> throw SyncException(tr("The computer no longer recognises this device – pair it again."), unauthorized = true)
                    res.code == 403 -> throw SyncException(errorText(text))
                    res.code == 404 -> throw SyncException(tr("The computer has an older version of WatchMeVod."), notFound = true)
                    else -> throw SyncException(tr("The computer answered with error {code}.", "code" to res.code))
                }
            }
        } catch (e: IOException) {
            throw SyncException(tr("No connection to the computer {addr}. Check that sync is turned on in WatchMeVod on the computer.", "addr" to "$host:$port"))
        }
    }

    private fun errorText(text: String): String =
        when (runCatching { json.decodeFromString<ErrorResponse>(text).error }.getOrDefault("")) {
            "bad_code" -> tr("Wrong code. Check the 6 digits on the computer.")
            "pairing_closed" -> tr("The code has expired or pairing is closed. Generate a new code on the computer.")
            else -> tr("The computer refused the connection.")
        }

    companion object {
        private fun hostForUrl(host: String) = if (host.contains(':') && !host.startsWith('[')) "[$host]" else host

        /** „192.168.1.10:47800” albo samo „192.168.1.10” -> (host, port). */
        fun parseAddress(text: String, defaultPort: Int = 47800): Pair<String, Int>? {
            val t = text.trim().removePrefix("http://").trimEnd('/')
            if (t.isEmpty()) return null
            val m = Regex("""^([A-Za-z0-9.\-]+)(?::(\d{1,5}))?$""").matchEntire(t) ?: return null
            val port = m.groupValues[2].toIntOrNull() ?: defaultPort
            if (port !in 1..65535) return null
            return m.groupValues[1] to port
        }

        /** Ostatni zapis wygrywa (jak na komputerze). Zwraca stan do zapisania lokalnie albo null. */
        fun newer(local: SyncState, remote: SyncState): SyncState? = if (remote.updatedAt > local.updatedAt) remote else null
    }
}
