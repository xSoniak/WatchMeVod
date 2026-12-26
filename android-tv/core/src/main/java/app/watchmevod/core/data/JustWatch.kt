// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import app.watchmevod.core.tr

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException

/** Tytuł z wynikami „gdzie obejrzę”. */
data class Title(
    val id: String,
    val isShow: Boolean,
    val title: String,
    val originalTitle: String?,
    val year: String,
    val overview: String,
    val poster: String?,
    val providers: Map<Kind, List<Provider>>,
    /** Kody gatunków JustWatch (np. „cmy”), czas trwania w minutach – do zakładki „Na wieczór”. */
    val genres: List<String> = emptyList(),
    val runtime: Int? = null,
    /** Ocena IMDb (np. 7.5), gdy JustWatch ją zna. */
    val imdb: Double? = null,
    val imdbVotes: Int? = null,
    val imdbId: String? = null,
    val seasons: Int? = null,
    /**
     * Opis nie jest w wybranym języku: JustWatch nie ma go np. po polsku i podał angielski.
     * [Translator.localize] go tłumaczy; gdy się nie uda, [overview] jest pusty, a flaga zostaje.
     */
    val overviewForeign: Boolean = false,
) {
    /** Opis do pokazania: przy nieudanym tłumaczeniu notka zamiast pustego miejsca. */
    val overviewText: String
        get() = overview.ifBlank { if (overviewForeign) tr("No description in the chosen language.") else "" }
}

/** Odcinek serialu z tytułem z JustWatch (do połączenia z ocenami). */
data class JwEpisode(val season: Int, val episode: Int, val title: String)

class JustWatchException(message: String) : Exception(message)

/**
 * Publiczne API, z którego korzysta strona justwatch.com – bez klucza i konta (tak samo jak na
 * komputerze: desktop/src/main/justwatch.js). Nieoficjalne, więc zapytania są tylko tutaj.
 */
class JustWatch(private val http: OkHttpClient, private val services: () -> List<Service>) {
    private val json = Json { ignoreUnknownKeys = true }
    private val cache = LinkedHashMap<String, Pair<Long, Any>>()

    suspend fun search(query: String, country: String, language: String): List<Title> {
        val q = query.trim()
        if (q.isEmpty()) return emptyList()
        val lang = language.substringBefore('-')
        return cached("s:$country:$lang:${q.lowercase()}") {
            val vars = buildJsonObject {
                putJsonObject("filter") { put("searchQuery", q) }
                put("country", country)
                put("language", lang)
                put("first", 20)
                putJsonObject("offers") { put("bestOnly", false) }
            }
            parseSearch(gql(SEARCH, vars), services(), lang = lang)
        }
    }

    /**
     * „Na wieczór”: losowe tytuły z filtrem (gatunki, lata, długość, platformy). [packages] to
     * technicalName pakietów; JustWatch filtruje po shortName, więc są tłumaczone przez [shortNames].
     * Wynik i tak trzeba przesiać po stronie aplikacji (Tonight.keep) – filtr platform JustWatch bywa luźny.
     */
    suspend fun discover(
        f: TonightFilter, packages: Collection<String>, seed: Int, country: String, language: String,
        quality: TonightQuality? = null, first: Int = 40,
    ): List<Title> {
        val lang = language.substringBefore('-')
        val short = shortNames(country)
        val vars = buildJsonObject {
            put("filter", Tonight.filterJson(f, packages.mapNotNull { short[it] }, withGenres = true, quality = quality))
            put("country", country)
            put("language", lang)
            put("first", first.coerceIn(1, 100))
            put("seed", seed)
            putJsonObject("offers") { put("bestOnly", false) }
        }
        return parseSearch(gql(DISCOVER, vars), services(), "popularTitles", lang)
    }

    /** Tytuły podobne do [id] (lista JustWatch „podobne”, do 100), z tym samym filtrem platform i progiem jakości. */
    suspend fun similar(
        id: String, f: TonightFilter, packages: Collection<String>, country: String, language: String,
        quality: TonightQuality? = null,
    ): List<Title> {
        val lang = language.substringBefore('-')
        val short = shortNames(country)
        return cached("sim:$country:$lang:$id:${f.key}:$quality:${packages.sorted().joinToString(",")}") {
            val vars = buildJsonObject {
                put("id", id)
                put("filter", Tonight.filterJson(f, packages.mapNotNull { short[it] }, withGenres = false, quality = quality))
                put("country", country)
                put("language", lang)
                put("first", 100)
                putJsonObject("offers") { put("bestOnly", false) }
            }
            val node = gql(SIMILAR, vars)["node"] as? JsonObject ?: JsonObject(emptyMap())
            parseSearch(node, services(), "similarTitlesV2", lang)
        }
    }

    /** technicalName -> shortName (kod, po którym filtruje JustWatch, np. netflix -> nfx). */
    suspend fun shortNames(country: String): Map<String, String> = cached("sn:$country") {
        val out = HashMap<String, String>()
        for (c in linkedSetOf(country, "US")) {
            val data = gql(PACKAGES, buildJsonObject { put("country", c) })
            for (p in data["packages"]?.jsonArray.orEmpty()) {
                val o = p.jsonObject
                val tech = o.str("technicalName") ?: continue
                val short = o.str("shortName") ?: continue
                out.putIfAbsent(tech, short)
            }
        }
        out
    }

    /** Tytuły odcinków serialu z JustWatch (w języku użytkownika), z 6h cache. */
    suspend fun episodes(id: String, country: String, language: String): List<JwEpisode> {
        val jwId = id.trim()
        if (!JW_ID_RE.matches(jwId)) return emptyList()
        val lang = language.substringBefore('-')
        return cached("ep:$country:$lang:$jwId") {
            val vars = buildJsonObject {
                put("id", jwId)
                put("country", country)
                put("language", lang)
            }
            val seasons = ((gql(EPISODES, vars)["node"] as? JsonObject)?.get("seasons") as? JsonArray).orEmpty()
            val out = ArrayList<JwEpisode>()
            for (s in seasons) {
                val so = s as? JsonObject ?: continue
                val sNum = (so["content"] as? JsonObject)?.str("seasonNumber")?.toIntOrNull()
                for (ep in (so["episodes"] as? JsonArray).orEmpty()) {
                    val c = (ep as? JsonObject)?.get("content") as? JsonObject ?: continue
                    val sn = c.str("seasonNumber")?.toIntOrNull() ?: sNum ?: continue
                    val en = c.str("episodeNumber")?.toIntOrNull() ?: continue
                    if (sn > 0 && en > 0) out.add(JwEpisode(sn, en, c.str("title").orEmpty()))
                }
            }
            out
        }
    }

    /** technicalName -> ścieżka ikony (katalog regionu, zapasowo US: YouTube, Twitch). */
    suspend fun packageIcons(country: String): Map<String, String> = cached("p:$country") {
        val icons = LinkedHashMap<String, String>()
        for (c in linkedSetOf(country, "US")) {
            val data = gql(PACKAGES, buildJsonObject { put("country", c) })
            for (p in data["packages"]?.jsonArray.orEmpty()) {
                val o = p.jsonObject
                val tech = o.str("technicalName") ?: continue
                val icon = o.str("icon") ?: continue
                icons.putIfAbsent(tech, icon)
            }
        }
        icons
    }

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T : Any> cached(key: String, block: suspend () -> T): T {
        synchronized(cache) { cache[key] }?.let { (at, v) -> if (System.currentTimeMillis() - at < TTL) return v as T }
        val v = block()
        synchronized(cache) {
            cache.remove(key)
            while (cache.size >= MAX_CACHE) cache.remove(cache.entries.first().key)
            cache[key] = System.currentTimeMillis() to v
        }
        return v
    }

    private suspend fun gql(query: String, variables: JsonObject): JsonObject = withContext(Dispatchers.IO) {
        val body = buildJsonObject {
            put("query", query)
            put("variables", variables)
        }.toString().toRequestBody("application/json".toMediaType())
        val req = Request.Builder().url(API).post(body).header("accept", "application/json").build()
        val text = try {
            http.newCall(req).execute().use { res ->
                if (res.code == 429) throw JustWatchException(tr("JustWatch is limiting requests for now – try again in a minute."))
                if (!res.isSuccessful) throw JustWatchException(tr("JustWatch: error {status}", "status" to res.code))
                res.body.string()
            }
        } catch (e: IOException) {
            throw JustWatchException(tr("No connection to JustWatch – check your internet."))
        }
        val root = try {
            json.parseToJsonElement(text).jsonObject
        } catch (e: Exception) {
            throw JustWatchException(tr("JustWatch changed its data format: {msg}", "msg" to (e.message ?: "JSON")))
        }
        (root["errors"] as? JsonArray)?.firstOrNull()?.let {
            val msg = (it as? JsonObject)?.str("message") ?: it.toString()
            throw JustWatchException(tr("JustWatch changed its data format: {msg}", "msg" to msg))
        }
        (root["data"] as? JsonObject) ?: JsonObject(emptyMap())
    }

    companion object {
        const val API = "https://apis.justwatch.com/graphql"
        const val IMG = "https://images.justwatch.com"
        private const val TTL = 6 * 3600_000L

        private val SEARCH = """
            query WmvSearch(${'$'}filter: TitleFilter!, ${'$'}country: Country!, ${'$'}language: Language!, ${'$'}first: Int!, ${'$'}offers: OfferFilter!) {
              popularTitles(country: ${'$'}country, filter: ${'$'}filter, first: ${'$'}first, sortBy: POPULAR, sortRandomSeed: 0) {
                edges { node {
                  id objectType
                  content(country: ${'$'}country, language: ${'$'}language) {
                    title originalTitle originalReleaseYear fullPath posterUrl shortDescription runtime genres { shortName }
                    scoring { imdbScore imdbVotes }
                    externalIds { imdbId }
                  }
                  ... on Show { totalSeasonCount }
                  en: content(country: ${'$'}country, language: "en") { shortDescription }
                  offers(country: ${'$'}country, platform: WEB, filter: ${'$'}offers) {
                    monetizationType presentationType standardWebURL
                    package { technicalName clearName icon }
                  }
                } }
              }
            }
        """.trimIndent()

        private val EPISODES = """
            query WmvEpisodes(${'$'}id: ID!, ${'$'}country: Country!, ${'$'}language: Language!) {
              node(id: ${'$'}id) {
                ... on Show {
                  seasons {
                    content(country: ${'$'}country, language: ${'$'}language) { seasonNumber }
                    episodes {
                      content(country: ${'$'}country, language: ${'$'}language) {
                        seasonNumber episodeNumber title
                      }
                    }
                  }
                }
              }
            }
        """.trimIndent()

        private val IMDB_RE = Regex("^tt\\d{5,10}$", RegexOption.IGNORE_CASE)
        private val JW_ID_RE = Regex("^[a-z]{1,4}\\d{1,12}$", RegexOption.IGNORE_CASE)
        private const val MAX_CACHE = 400

        private val NODE = """
            id objectType
            content(country: ${'$'}country, language: ${'$'}language) {
              title originalTitle originalReleaseYear fullPath posterUrl shortDescription runtime genres { shortName }
              scoring { imdbScore imdbVotes }
              externalIds { imdbId }
            }
            ... on Show { totalSeasonCount }
            en: content(country: ${'$'}country, language: "en") { shortDescription }
            offers(country: ${'$'}country, platform: WEB, filter: ${'$'}offers) {
              monetizationType presentationType standardWebURL
              package { technicalName clearName icon }
            }
        """.trimIndent()

        private val DISCOVER = """
            query WmvTonight(${'$'}filter: TitleFilter!, ${'$'}country: Country!, ${'$'}language: Language!, ${'$'}first: Int!, ${'$'}seed: Int!, ${'$'}offers: OfferFilter!) {
              popularTitles(country: ${'$'}country, filter: ${'$'}filter, first: ${'$'}first, sortBy: RANDOM, sortRandomSeed: ${'$'}seed) {
                edges { node { $NODE } }
              }
            }
        """.trimIndent()

        private val SIMILAR = """
            query WmvSimilar(${'$'}id: ID!, ${'$'}filter: TitleFilter, ${'$'}country: Country!, ${'$'}language: Language!, ${'$'}first: Int!, ${'$'}offers: OfferFilter!) {
              node(id: ${'$'}id) { ... on MovieOrShow {
                similarTitlesV2(country: ${'$'}country, filter: ${'$'}filter, first: ${'$'}first) { edges { node { $NODE } } }
              } }
            }
        """.trimIndent()

        private val PACKAGES = """
            query WmvPackages(${'$'}country: Country!) {
              packages(country: ${'$'}country, platform: WEB) { technicalName shortName clearName icon }
            }
        """.trimIndent()

        /** Ścieżki JustWatch mają postać /poster/123/{profile}/nazwa.{format}. */
        fun imageUrl(template: String?, profile: String, format: String = "webp"): String? =
            template?.let { IMG + it.replace("{profile}", profile).replace("{format}", format) }

        /** Odpowiedź wyszukiwania -> tytuły (osobno, żeby dało się ją sprawdzić testem). */
        fun parseSearch(data: JsonObject, services: List<Service>, field: String = "popularTitles", lang: String = "en"): List<Title> {
            val edges = ((data[field] as? JsonObject)?.get("edges") as? JsonArray).orEmpty()
            return edges.mapNotNull { e ->
                val n = ((e as? JsonObject)?.get("node") as? JsonObject) ?: return@mapNotNull null
                val type = n.str("objectType")
                if (type != "MOVIE" && type != "SHOW") return@mapNotNull null
                val c = n["content"] as? JsonObject ?: return@mapNotNull null
                val offers = (n["offers"] as? JsonArray).orEmpty().mapNotNull { o ->
                    val ob = o as? JsonObject ?: return@mapNotNull null
                    val pkg = ob["package"] as? JsonObject
                    RawOffer(ob.str("monetizationType"), ob.str("presentationType"), ob.str("standardWebURL"),
                        pkg?.str("technicalName"), pkg?.str("clearName"), pkg?.str("icon"))
                }
                val overview = c.str("shortDescription").orEmpty()
                val en = (n["en"] as? JsonObject)?.str("shortDescription")
                Title(
                    id = n.str("id") ?: return@mapNotNull null,
                    isShow = type == "SHOW",
                    title = c.str("title") ?: return@mapNotNull null,
                    originalTitle = c.str("originalTitle"),
                    year = c.str("originalReleaseYear").orEmpty(),
                    overview = overview,
                    poster = imageUrl(c.str("posterUrl"), "s332"),
                    providers = Offers.group(services, offers),
                    genres = (c["genres"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonObject)?.str("shortName") },
                    runtime = c.str("runtime")?.toIntOrNull()?.takeIf { it > 0 },
                    imdb = (c["scoring"] as? JsonObject)?.str("imdbScore")?.toDoubleOrNull()?.takeIf { it > 0 },
                    imdbVotes = (c["scoring"] as? JsonObject)?.str("imdbVotes")?.toIntOrNull()?.takeIf { it > 0 },
                    imdbId = (c["externalIds"] as? JsonObject)?.str("imdbId")?.takeIf { IMDB_RE.matches(it) },
                    seasons = if (type == "SHOW") n.str("totalSeasonCount")?.toIntOrNull()?.takeIf { it > 0 } else null,
                    overviewForeign = !lang.startsWith("en") && overview.isNotBlank() && overview == en,
                )
            }
        }
    }
}

private fun JsonObject.str(key: String): String? = when (val v: JsonElement? = this[key]) {
    null, JsonNull -> null
    is JsonPrimitive -> v.contentOrNull
    else -> null
}
