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
)

class JustWatchException(message: String) : Exception(message)

/**
 * Publiczne API, z którego korzysta strona justwatch.com – bez klucza i konta (tak samo jak na
 * komputerze: desktop/src/main/justwatch.js). Nieoficjalne, więc zapytania są tylko tutaj.
 */
class JustWatch(private val http: OkHttpClient, private val services: () -> List<Service>) {
    private val json = Json { ignoreUnknownKeys = true }
    private val cache = HashMap<String, Pair<Long, Any>>()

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
            parseSearch(gql(SEARCH, vars), services())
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
        synchronized(cache) { cache[key] = System.currentTimeMillis() to v }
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
        val root = json.parseToJsonElement(text).jsonObject
        (root["errors"] as? JsonArray)?.firstOrNull()?.let {
            throw JustWatchException(tr("JustWatch changed its data format: {msg}", "msg" to it.jsonObject.str("message")))
        }
        root["data"]?.jsonObject ?: JsonObject(emptyMap())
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
                    title originalTitle originalReleaseYear fullPath posterUrl shortDescription
                  }
                  offers(country: ${'$'}country, platform: WEB, filter: ${'$'}offers) {
                    monetizationType presentationType standardWebURL
                    package { technicalName clearName icon }
                  }
                } }
              }
            }
        """.trimIndent()

        private val PACKAGES = """
            query WmvPackages(${'$'}country: Country!) {
              packages(country: ${'$'}country, platform: WEB) { technicalName clearName icon }
            }
        """.trimIndent()

        /** Ścieżki JustWatch mają postać /poster/123/{profile}/nazwa.{format}. */
        fun imageUrl(template: String?, profile: String, format: String = "webp"): String? =
            template?.let { IMG + it.replace("{profile}", profile).replace("{format}", format) }

        /** Odpowiedź wyszukiwania -> tytuły (osobno, żeby dało się ją sprawdzić testem). */
        fun parseSearch(data: JsonObject, services: List<Service>): List<Title> {
            val edges = data["popularTitles"]?.jsonObject?.get("edges")?.jsonArray.orEmpty()
            return edges.mapNotNull { e ->
                val n = e.jsonObject["node"]?.jsonObject ?: return@mapNotNull null
                val type = n.str("objectType")
                if (type != "MOVIE" && type != "SHOW") return@mapNotNull null
                val c = n["content"]?.jsonObject ?: return@mapNotNull null
                val offers = n["offers"]?.jsonArray.orEmpty().map { o ->
                    val ob = o.jsonObject
                    val pkg = ob["package"]?.jsonObject
                    RawOffer(ob.str("monetizationType"), ob.str("presentationType"), ob.str("standardWebURL"),
                        pkg?.str("technicalName"), pkg?.str("clearName"), pkg?.str("icon"))
                }
                Title(
                    id = n.str("id") ?: return@mapNotNull null,
                    isShow = type == "SHOW",
                    title = c.str("title") ?: return@mapNotNull null,
                    originalTitle = c.str("originalTitle"),
                    year = c.str("originalReleaseYear").orEmpty(),
                    overview = c.str("shortDescription").orEmpty(),
                    poster = imageUrl(c.str("posterUrl"), "s332"),
                    providers = Offers.group(services, offers),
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
