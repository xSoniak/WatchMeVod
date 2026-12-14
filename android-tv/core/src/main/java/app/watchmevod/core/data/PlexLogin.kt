// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class PlexPin(val id: Long, val code: String)

/** Serwer Plex z konta: adres w domu (http), poza domem (https, bez przekaźnika) i token do niego. */
data class PlexServer(val name: String, val machine: String, val token: String, val owned: Boolean, val local: String?, val remote: String?)

/**
 * Logowanie do Plex bez hasła w aplikacji (PIN plex.tv, jak w innych aplikacjach Plex): aplikacja zakłada PIN,
 * użytkownik loguje się na stronie Plex w przeglądarce i zatwierdza, a aplikacja odczytuje token i listę serwerów.
 * Odpowiednik w panelu: server/web/watch.js (plexPin…).
 */
class PlexLogin(http: OkHttpClient, private val clientId: String, private val base: String = "https://plex.tv") {
    private val client = http.newBuilder().connectTimeout(5, TimeUnit.SECONDS).readTimeout(10, TimeUnit.SECONDS).build()
    private val json = Json { ignoreUnknownKeys = true }

    private fun req(path: String, token: String? = null) = Request.Builder().url(base + path)
        .header("Accept", "application/json")
        .header("X-Plex-Product", "WatchMeVod")
        .header("X-Plex-Client-Identifier", clientId)
        .apply { if (token != null) header("X-Plex-Token", token) }

    private fun call(r: Request): String = client.newCall(r).execute().use { res ->
        if (res.code == 401) throw LibLoginException("lib_bad_login")
        if (!res.isSuccessful) throw IOException("HTTP ${res.code}")
        res.body.string()
    }

    private fun JsonObject.s(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull

    /** Nowy PIN (POST /api/v2/pins?strong=true). */
    suspend fun pin(): PlexPin = withContext(Dispatchers.IO) {
        val o = json.parseToJsonElement(call(req("/api/v2/pins?strong=true").post(ByteArray(0).toRequestBody()).build())) as JsonObject
        PlexPin((o["id"] as? JsonPrimitive)?.longOrNull ?: throw IOException("pin"), o.s("code") ?: throw IOException("pin"))
    }

    /** Strona Plex, na której użytkownik loguje się i zatwierdza WatchMeVod. */
    fun authUrl(pin: PlexPin): String =
        "https://app.plex.tv/auth#?clientID=${enc(clientId)}&code=${enc(pin.code)}&context%5Bdevice%5D%5Bproduct%5D=WatchMeVod"

    /** Token konta, gdy użytkownik już zatwierdził; null – jeszcze nie. */
    suspend fun check(pin: PlexPin): String? = withContext(Dispatchers.IO) {
        val o = json.parseToJsonElement(call(req("/api/v2/pins/${pin.id}").build())) as JsonObject
        o.s("authToken")?.takeIf { it.isNotEmpty() }
    }

    /** Serwery Plex Media Server na koncie (GET /api/v2/resources) – najpierw własne. */
    suspend fun servers(token: String): List<PlexServer> = withContext(Dispatchers.IO) {
        val list = json.parseToJsonElement(call(req("/api/v2/resources?includeHttps=1&includeRelay=0", token).build())) as? JsonArray
        parseServers(list ?: JsonArray(emptyList()), token)
    }

    companion object {
        private fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

        /** Lista z /api/v2/resources → serwery z adresami (testy: PlexLoginTest). */
        fun parseServers(list: JsonArray, accountToken: String): List<PlexServer> = list.mapNotNull { it as? JsonObject }
            .filter { (it["provides"] as? JsonPrimitive)?.contentOrNull.orEmpty().split(',').contains("server") }
            .mapNotNull { r ->
                fun JsonObject.s(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull
                fun JsonObject.b(k: String) = (this[k] as? JsonPrimitive)?.booleanOrNull == true
                val machine = r.s("clientIdentifier") ?: return@mapNotNull null
                val conns = (r["connections"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.filter { !it.b("relay") && !it.b("IPv6") }
                // W domu: zwykły http na adres lokalny (działa też bez DNS plex.direct); poza domem: adres https serwera.
                val local = conns.firstOrNull { it.b("local") }?.let { c ->
                    val host = c.s("address") ?: return@let null
                    val port = (c["port"] as? JsonPrimitive)?.intOrNull ?: 32400
                    "http://$host:$port"
                }
                val remote = conns.firstOrNull { !it.b("local") && it.s("uri")?.startsWith("https://") == true }?.s("uri")?.trimEnd('/')
                if (local == null && remote == null) return@mapNotNull null
                PlexServer(r.s("name") ?: "Plex", machine, r.s("accessToken")?.takeIf { it.isNotEmpty() } ?: accountToken, r.b("owned"), local, remote)
            }
            .sortedByDescending { it.owned }
    }
}
