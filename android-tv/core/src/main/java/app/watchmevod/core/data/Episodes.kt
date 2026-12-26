// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import app.watchmevod.core.tr
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.net.URLEncoder

@Serializable
data class EpisodeItem(
    val episode: Int,
    val rating: Double? = null,
    val votes: Int = 0,
    val title: String = "",
)

@Serializable
data class SeasonEpisodes(
    val season: Int,
    val episodes: List<EpisodeItem> = emptyList(),
)

@Serializable
data class EpisodesData(
    val source: String = "imdb",
    val imdbId: String = "",
    val seasons: List<SeasonEpisodes> = emptyList(),
)

class EpisodesException(message: String) : Exception(message)

/**
 * Oceny wszystkich odcinków serialu:
 * 1) gdy urządzenie jest połączone z serwerem WatchMeVod Sync – pobiera oficjalne oceny IMDb (/v2/episodes),
 * 2) bez serwera (lub gdy serwer jeszcze nie obsługuje /v2/episodes) – awaryjnie z publicznego TVMaze API
 *    i uzupełnia tytuły odcinków z JustWatch w języku użytkownika.
 */
class EpisodesLoader(
    private val http: OkHttpClient,
    private val cloud: CloudSync?,
    private val justWatch: JustWatch?,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val cache = LinkedHashMap<String, Pair<Long, EpisodesData>>()

    suspend fun load(imdbId: String, jwId: String?, country: String, language: String): EpisodesData {
        val id = imdbId.trim()
        if (!IMDB_RE.matches(id)) throw EpisodesException(tr("No IMDb identifier for this series."))
        val lang = language.substringBefore('-')
        val c = cloud
        val logged = c?.data?.loggedIn == true
        val key = "${if (logged) "cloud" else "tvmaze"}:$country:$lang:$id:${jwId.orEmpty()}"
        synchronized(cache) { cache[key] }?.let { (at, v) -> if (System.currentTimeMillis() - at < TTL) return v }

        var data: EpisodesData? = null
        if (logged && c != null) {
            data = runCatching { c.episodes(id, jwId, country, lang) }.getOrNull()
        }
        if (data == null) {
            data = fromTvMaze(id, jwId, country, lang)
        }
        synchronized(cache) {
            cache.remove(key)
            while (cache.size >= MAX_CACHE) cache.remove(cache.entries.first().key)
            cache[key] = System.currentTimeMillis() to data
        }
        return data
    }

    private suspend fun fromTvMaze(imdbId: String, jwId: String?, country: String, lang: String): EpisodesData = coroutineScope {
        val jwDeferred = if (jwId != null && justWatch != null) {
            async { runCatching { justWatch.episodes(jwId, country, lang) }.getOrDefault(emptyList()) }
        } else null

        val showId = withContext(Dispatchers.IO) {
            val url = "$TVMAZE/lookup/shows?imdb=${URLEncoder.encode(imdbId, "UTF-8")}"
            val req = Request.Builder().url(url).get().build()
            try {
                http.newCall(req).execute().use { res ->
                    if (res.code == 404) return@use null
                    if (!res.isSuccessful) throw EpisodesException(tr("Couldn’t load episode ratings – try again shortly."))
                    val obj = json.parseToJsonElement(res.body.string()) as? JsonObject
                    (obj?.get("id") as? JsonPrimitive)?.intOrNull
                }
            } catch (e: EpisodesException) {
                throw e
            } catch (_: IOException) {
                throw EpisodesException(tr("Couldn’t load episode ratings – try again shortly."))
            } catch (_: Exception) {
                null
            }
        }

        val rawEps = if (showId != null) {
            withContext(Dispatchers.IO) {
                val req = Request.Builder().url("$TVMAZE/shows/$showId/episodes").get().build()
                try {
                    http.newCall(req).execute().use { res ->
                        if (!res.isSuccessful) return@use emptyList()
                        (json.parseToJsonElement(res.body.string()) as? JsonArray).orEmpty()
                    }
                } catch (_: Exception) {
                    emptyList()
                }
            }
        } else emptyList()

        val titles = HashMap<Pair<Int, Int>, String>()
        for (e in jwDeferred?.await().orEmpty()) {
            if (e.title.isNotBlank()) titles[e.season to e.episode] = e.title
        }

        val bySeason = LinkedHashMap<Int, MutableList<EpisodeItem>>()
        for (el in rawEps) {
            val o = el as? JsonObject ?: continue
            val sn = (o["season"] as? JsonPrimitive)?.intOrNull ?: continue
            val en = (o["number"] as? JsonPrimitive)?.intOrNull ?: continue
            if (sn <= 0 || en <= 0) continue
            val rating = ((o["rating"] as? JsonObject)?.get("average") as? JsonPrimitive)?.doubleOrNull?.takeIf { it > 0.0 }
            val name = (o["name"] as? JsonPrimitive)?.contentOrNull.orEmpty()
            bySeason.getOrPut(sn) { ArrayList() }.add(
                EpisodeItem(
                    episode = en,
                    rating = rating,
                    votes = 0,
                    title = titles[sn to en] ?: name,
                ),
            )
        }
        val seasons = bySeason.entries
            .sortedBy { it.key }
            .map { (s, list) -> SeasonEpisodes(s, list.sortedBy { it.episode }) }
        EpisodesData(source = "tvmaze", imdbId = imdbId, seasons = seasons)
    }

    companion object {
        private const val TVMAZE = "https://api.tvmaze.com"
        private const val TTL = 6 * 3600_000L
        private const val MAX_CACHE = 200
        private val IMDB_RE = Regex("^tt\\d{5,10}$", RegexOption.IGNORE_CASE)
    }
}
