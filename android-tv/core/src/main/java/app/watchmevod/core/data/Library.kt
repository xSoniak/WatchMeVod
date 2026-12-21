// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.net.URI
import java.text.Normalizer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Wyszukiwanie we własnej bibliotece Jellyfin/Plex – ten sam algorytm co desktop/src/main/library.js.
 * Logowanie przychodzi z komputera zaszyfrowane (rekord x:lib:<id>), adres serwera z rekordu s:serviceUrl:<id>.
 */
data class LibAuth(val kind: String, val token: String, val userId: String? = null, val serverId: String? = null, val machine: String? = null)

data class LibServer(val id: String, val bases: List<String>, val auth: LibAuth)

class LibLoginException(val code: String) : Exception(code)

/** Pozycja „oglądaj dalej” z własnego serwera i to samo jako LibItem (otwieranie z logowaniem). */
data class LibContinue(val item: ContinueItem, val lib: LibItem)

data class LibItem(
    val serviceId: String,
    val key: String,
    val title: String,
    val originalTitle: String?,
    val year: String?,
    val isShow: Boolean,
    val base: String,
    val url: String,
    val poster: String?,
    /** Plex „On Deck”: miejsce wznowienia w ms (aplikacja Plex na TV wznawia od niego). */
    val offsetMs: Long? = null,
)

/** error: "signed_out" | "unreachable" */
data class LibError(val serviceId: String, val error: String)

data class LibResult(val items: List<LibItem> = emptyList(), val errors: List<LibError> = emptyList())

object LibraryMatch {
    fun normTitle(s: String?): String {
        val t = Normalizer.normalize(s.orEmpty(), Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")
            .replace("ł", "l").replace("Ł", "l").lowercase()
            .replace("&", " and ")
            .replace(Regex("[^a-z0-9]+"), " ")
            .trim()
        return t.replace(Regex("^(the|a|an) "), "").trim()
    }

    /** Ta sama pozycja co wynik JustWatch: tytuł albo oryginalny, ten sam rodzaj, rok ±1. */
    fun same(lib: LibItem, t: Title): Boolean {
        val n = normTitle(lib.title)
        if (n.isEmpty()) return false
        val titleOk = n == normTitle(t.title) || n == normTitle(t.originalTitle) ||
            (lib.originalTitle != null && normTitle(lib.originalTitle) == normTitle(t.originalTitle ?: t.title))
        if (!titleOk || lib.isShow != t.isShow) return false
        val a = lib.year?.toIntOrNull() ?: return true
        val b = t.year.toIntOrNull() ?: return true
        return kotlin.math.abs(a - b) <= 1
    }

    /** Adresy serwera z rekordu s:serviceUrl:<id> (tekst albo { local, remote }) – najpierw w domu. */
    fun bases(v: kotlinx.serialization.json.JsonElement?): List<String> {
        val raw = when (v) {
            is JsonPrimitive -> listOfNotNull(v.contentOrNull)
            is JsonObject -> listOf("local", "remote").mapNotNull { (v[it] as? JsonPrimitive)?.contentOrNull }
            else -> emptyList()
        }
        return raw.mapNotNull(::normalizeServer).distinct()
    }

    /** Jak normalizeServerUrl w desktop/src/main/services.js: http(s), bez /web/… na końcu. */
    fun normalizeServer(text: String): String? {
        var t = text.trim()
        if (t.isEmpty()) return null
        if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(t)) t = "http://$t"
        val u = runCatching { URI(t) }.getOrNull() ?: return null
        val host = u.host ?: return null
        val port = if (u.port > 0) ":${u.port}" else ""
        val path = (u.rawPath ?: "").replace(Regex("/web(/.*)?$", RegexOption.IGNORE_CASE), "").trimEnd('/')
        return "${u.scheme.lowercase()}://$host$port$path"
    }

    /**
     * localStorage do wpisania przed otwarciem pozycji w przeglądarce aplikacji – Jellyfin/Plex Web
     * widzą wtedy użytkownika jako zalogowanego (to samo logowanie co na komputerze).
     */
    fun storage(item: LibItem, auth: LibAuth): Map<String, String> = when (auth.kind) {
        "jellyfin" -> mapOf(
            "jellyfin_credentials" to buildJsonObject {
                put("Servers", buildJsonArray {
                    add(buildJsonObject {
                        put("Id", auth.serverId.orEmpty())
                        put("ManualAddress", item.base)
                        put("LastConnectionMode", 2)
                        put("AccessToken", auth.token)
                        put("UserId", auth.userId.orEmpty())
                        put("DateLastAccessed", System.currentTimeMillis())
                    })
                })
            }.toString(),
        )
        "plex" -> mapOf("myPlexAccessToken" to auth.token)
        else -> emptyMap()
    }

    /** Strona startowa w originie serwera: zapisuje bieżące logowanie i przechodzi do pozycji. */
    fun bootstrapHtml(target: String, storage: Map<String, String>): String {
        fun jsStr(s: String) = JsonPrimitive(s).toString().replace("</", "<\\/")
        val sets = storage.entries.joinToString("") { (k, v) ->
            "localStorage.setItem(${jsStr(k)},${jsStr(v)});"
        }
        return "<!doctype html><script>try{$sets}catch(e){}location.replace(${jsStr(target)});</script>"
    }
}

class MediaLibrary(http: OkHttpClient, private val now: () -> Long = System::currentTimeMillis) {
    private val client = http.newBuilder()
        .connectTimeout(1500, TimeUnit.MILLISECONDS).readTimeout(3, TimeUnit.SECONDS).callTimeout(3, TimeUnit.SECONDS).build()
    private val json = Json { ignoreUnknownKeys = true }
    private val cache = ConcurrentHashMap<String, Pair<Long, List<LibItem>>>()

    private class SignedOut : IOException("signed_out")

    private fun get(url: String, auth: LibAuth): String {
        val b = Request.Builder().url(url).header("Accept", "application/json")
        if (auth.kind == "jellyfin") {
            b.header("Authorization", "MediaBrowser Client=\"WatchMeVod\", Device=\"WatchMeVod\", DeviceId=\"watchmevod-android\", Version=\"1\", Token=\"${auth.token}\"")
        } else {
            b.header("X-Plex-Token", auth.token)
        }
        client.newCall(b.build()).execute().use { r ->
            if (r.code == 401 || r.code == 403) throw SignedOut()
            if (!r.isSuccessful) throw IOException("HTTP ${r.code}")
            return r.body.string()
        }
    }

    private fun JsonObject.s(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull
    private fun JsonObject.int(k: String) = (this[k] as? JsonPrimitive)?.intOrNull

    private fun jellyfin(base: String, a: LibAuth, q: String): List<LibItem> {
        val params = "searchTerm=${enc(q)}&IncludeItemTypes=Movie,Series&Recursive=true&Limit=8&Fields=ProductionYear,OriginalTitle&EnableTotalRecordCount=false"
        val body = try {
            get("$base/Items?$params&userId=${enc(a.userId.orEmpty())}", a)
        } catch (e: SignedOut) {
            throw e
        } catch (e: IOException) {
            get("$base/Users/${enc(a.userId.orEmpty())}/Items?$params", a) // starsze serwery
        }
        val items = (json.parseToJsonElement(body).jsonObject["Items"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
        return items.take(8).mapNotNull { x ->
            val id = x.s("Id") ?: return@mapNotNull null
            val server = a.serverId ?: x.s("ServerId")
            val hasPoster = (x["ImageTags"] as? JsonObject)?.containsKey("Primary") == true
            LibItem(
                serviceId = "jellyfin", key = id, title = x.s("Name") ?: return@mapNotNull null, originalTitle = x.s("OriginalTitle"),
                year = (x["ProductionYear"] as? JsonPrimitive)?.intOrNull?.toString(), isShow = x.s("Type") == "Series", base = base,
                url = "$base/web/#/details?id=${enc(id)}" + (server?.let { "&serverId=${enc(it)}" } ?: ""),
                poster = if (hasPoster) "$base/Items/${enc(id)}/Images/Primary?fillHeight=300&quality=80" else null,
            )
        }
    }

    private fun plex(base: String, a: LibAuth, q: String): List<LibItem> {
        val body = get("$base/hubs/search?query=${enc(q)}&limit=8&includeCollections=0", a)
        val hubs = (json.parseToJsonElement(body).jsonObject["MediaContainer"] as? JsonObject)?.get("Hub") as? JsonArray
        return hubs.orEmpty().mapNotNull { it as? JsonObject }
            .filter { it.s("type") == "movie" || it.s("type") == "show" }
            .flatMap { (it["Metadata"] as? JsonArray).orEmpty().mapNotNull { m -> m as? JsonObject } }
            .filter { it.s("type") == "movie" || it.s("type") == "show" }
            .mapNotNull { x ->
                val key = x.s("ratingKey") ?: return@mapNotNull null
                LibItem(
                    serviceId = "plex", key = key, title = x.s("title") ?: return@mapNotNull null, originalTitle = x.s("originalTitle"),
                    year = (x["year"] as? JsonPrimitive)?.intOrNull?.toString(), isShow = x.s("type") == "show", base = base,
                    url = "$base/web/index.html#!/server/${enc(a.machine.orEmpty())}/details?key=${enc("/library/metadata/$key")}",
                    poster = x.s("thumb")?.let { "$base/photo/:/transcode?width=200&height=300&minSize=1&upscale=1&url=${enc(it)}&X-Plex-Token=${enc(a.token)}" },
                )
            }
            .distinctBy { it.key }
            .take(8)
    }

    private fun one(server: LibServer, q: String): List<LibItem> {
        val key = "${server.id}|${server.bases}|${q.lowercase()}"
        cache[key]?.let { (at, items) -> if (now() - at < 5 * 60_000) return items }
        var last: IOException = IOException("no_address")
        for (base in server.bases) {
            if (base.toHttpUrlOrNull() == null) continue
            try {
                val items = if (server.id == "jellyfin") jellyfin(base, server.auth, q) else plex(base, server.auth, q)
                if (cache.size > 100) cache.clear()
                cache[key] = now() to items
                return items
            } catch (e: SignedOut) {
                throw e
            } catch (e: IOException) {
                last = e // w domu nie odpowiada – adres poza domem
            } catch (e: RuntimeException) {
                last = IOException(e.message) // zła odpowiedź (np. nie ten serwer)
            }
        }
        throw last
    }

    /**
     * Logowanie do Jellyfin nazwą i hasłem (`POST /Users/AuthenticateByName`) – na telefonie bez komputera.
     * Próbuje adresów po kolei; zwraca adres, który odpowiedział, i logowanie.
     * Wyjątek [LibLoginException]: „lib_bad_login”, „lib_not_jellyfin” albo „lib_unreachable”.
     */
    suspend fun jellyfinSignIn(bases: List<String>, user: String, password: String): Pair<String, LibAuth> = withContext(Dispatchers.IO) {
        val c = client.newBuilder().readTimeout(8, TimeUnit.SECONDS).callTimeout(10, TimeUnit.SECONDS).build()
        var last = "lib_unreachable"
        for (base in bases) {
            if ("$base/Users/AuthenticateByName".toHttpUrlOrNull() == null) continue
            val body = buildJsonObject {
                put("Username", user)
                put("Pw", password)
            }.toString()
            val req = Request.Builder().url("$base/Users/AuthenticateByName")
                .header("Accept", "application/json")
                .header("Authorization", "MediaBrowser Client=\"WatchMeVod\", Device=\"WatchMeVod\", DeviceId=\"watchmevod-android\", Version=\"1\"")
                .post(body.toRequestBody("application/json".toMediaType()))
                .build()
            try {
                c.newCall(req).execute().use { r ->
                    if (r.code == 401 || r.code == 403) throw LibLoginException("lib_bad_login")
                    val o = if (r.isSuccessful) runCatching { json.parseToJsonElement(r.body.string()).jsonObject }.getOrNull() else null
                    val token = o?.s("AccessToken")
                    val userObj = o?.get("User") as? JsonObject
                    val userId = userObj?.s("Id")
                    if (token.isNullOrEmpty() || userId.isNullOrEmpty()) {
                        last = "lib_not_jellyfin"
                    } else {
                        return@withContext base to LibAuth("jellyfin", token, userId, o.s("ServerId") ?: userObj.s("ServerId"))
                    }
                }
            } catch (e: IOException) {
                // w domu nie odpowiada – adres poza domem
            }
        }
        throw LibLoginException(last)
    }

    // ---------- „oglądaj dalej” z biblioteki (jak desktop library.js resume) ----------

    private fun episodeLabel(season: Int?, episode: Int?, name: String?): String? {
        val se = listOfNotNull(season?.let { "S$it" }, episode?.let { "E$it" }).joinToString(" · ")
        return listOf(se, name.orEmpty()).filter { it.isNotEmpty() }.joinToString(" · ").ifEmpty { null }
    }

    private fun JsonObject.l(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull()

    private fun jellyfinResume(base: String, a: LibAuth): List<LibContinue> {
        val params = "Limit=12&MediaTypes=Video&EnableTotalRecordCount=false&Fields=ProductionYear&EnableImageTypes=Primary"
        val body = try {
            get("$base/UserItems/Resume?$params&userId=${enc(a.userId.orEmpty())}", a)
        } catch (e: SignedOut) {
            throw e
        } catch (e: IOException) {
            get("$base/Users/${enc(a.userId.orEmpty())}/Items/Resume?$params", a) // starsze serwery
        }
        val items = (json.parseToJsonElement(body).jsonObject["Items"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
        return items.take(12).mapNotNull { x ->
            val id = x.s("Id") ?: return@mapNotNull null
            val ep = x.s("Type") == "Episode"
            val ud = x["UserData"] as? JsonObject
            val pos = (ud?.l("PlaybackPositionTicks") ?: 0.0) / 1e7
            val dur = (x.l("RunTimeTicks") ?: 0.0) / 1e7
            val pct = ud?.l("PlayedPercentage")?.takeIf { it > 0 }?.let { minOf(1.0, it / 100) }
            val imgId = if (ep && x.s("SeriesId") != null && x.s("SeriesPrimaryImageTag") != null) x.s("SeriesId")
                else if ((x["ImageTags"] as? JsonObject)?.containsKey("Primary") == true) id else null
            val server = a.serverId ?: x.s("ServerId")
            val title = (if (ep) x.s("SeriesName") else null) ?: x.s("Name") ?: return@mapNotNull null
            val url = "$base/web/#/details?id=${enc(id)}" + (server?.let { "&serverId=${enc(it)}" } ?: "")
            val poster = imgId?.let { "$base/Items/${enc(it)}/Images/Primary?fillHeight=300&quality=80" }
            val sub = if (ep) episodeLabel(x.int("ParentIndexNumber"), x.int("IndexNumber"), x.s("Name")) else x.int("ProductionYear")?.toString()
            val at = runCatching { java.time.Instant.parse(ud?.s("LastPlayedDate")).toEpochMilli() }.getOrDefault(0L)
            LibContinue(
                ContinueItem("jellyfin:$id", "jellyfin", title, sub, poster, url, pct ?: if (dur > 0) minOf(1.0, pos / dur) else null, at),
                LibItem("jellyfin", id, title, null, null, ep, base, url, poster),
            )
        }
    }

    private fun plexResume(base: String, a: LibAuth): List<LibContinue> {
        val body = get("$base/library/onDeck?X-Plex-Container-Start=0&X-Plex-Container-Size=12", a)
        val items = ((json.parseToJsonElement(body).jsonObject["MediaContainer"] as? JsonObject)?.get("Metadata") as? JsonArray)
            .orEmpty().mapNotNull { it as? JsonObject }.filter { it.s("type") == "movie" || it.s("type") == "episode" }
        return items.take(12).mapNotNull { x ->
            val key = x.s("ratingKey") ?: return@mapNotNull null
            val ep = x.s("type") == "episode"
            val title = (if (ep) x.s("grandparentTitle") else null) ?: x.s("title") ?: return@mapNotNull null
            val pos = (x.l("viewOffset") ?: 0.0) / 1000
            val dur = (x.l("duration") ?: 0.0) / 1000
            val thumb = (if (ep) x.s("grandparentThumb") else null) ?: x.s("thumb")
            val url = "$base/web/index.html#!/server/${enc(a.machine.orEmpty())}/details?key=${enc("/library/metadata/$key")}"
            val poster = thumb?.let { "$base/photo/:/transcode?width=200&height=300&minSize=1&upscale=1&url=${enc(it)}&X-Plex-Token=${enc(a.token)}" }
            val sub = if (ep) episodeLabel(x.int("parentIndex"), x.int("index"), x.s("title")) else x.int("year")?.toString()
            val at = ((x.l("lastViewedAt") ?: x.l("addedAt") ?: 0.0) * 1000).toLong()
            LibContinue(
                ContinueItem("plex:$key", "plex", title, sub, poster, url, if (dur > 0) minOf(1.0, pos / dur) else null, at),
                LibItem("plex", key, title, null, null, ep, base, url, poster, (x.l("viewOffset") ?: 0.0).toLong().takeIf { it > 0 }),
            )
        }
    }

    /** Rozpoczęte pozycje z każdego serwera, który odpowiedział (pierwszy działający adres); reszta pominięta. */
    suspend fun resume(servers: List<LibServer>): Map<String, List<LibContinue>> = withContext(Dispatchers.IO) {
        coroutineScope {
            servers.map { s ->
                async {
                    for (base in s.bases) {
                        if (base.toHttpUrlOrNull() == null) continue
                        try {
                            return@async s.id to (if (s.id == "jellyfin") jellyfinResume(base, s.auth) else plexResume(base, s.auth))
                        } catch (e: kotlinx.coroutines.CancellationException) {
                            throw e
                        } catch (e: SignedOut) {
                            return@async null
                        } catch (e: Exception) {
                            // następny adres
                        }
                    }
                    null
                }
            }.awaitAll().filterNotNull().toMap()
        }
    }

    /** Wszystkie serwery równolegle; krótki limit czasu, żeby nie spowalniać wyników z JustWatch. */
    suspend fun search(query: String, servers: List<LibServer>): LibResult = withContext(Dispatchers.IO) {
        val q = query.trim().take(200)
        if (q.isEmpty() || servers.isEmpty()) return@withContext LibResult()
        val parts = coroutineScope {
            servers.map { s ->
                async {
                    try {
                        one(s, q) to null
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e
                    } catch (e: SignedOut) {
                        emptyList<LibItem>() to LibError(s.id, "signed_out")
                    } catch (e: Exception) {
                        emptyList<LibItem>() to LibError(s.id, "unreachable")
                    }
                }
            }.awaitAll()
        }
        LibResult(parts.flatMap { it.first }, parts.mapNotNull { it.second })
    }

    private fun enc(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
}
