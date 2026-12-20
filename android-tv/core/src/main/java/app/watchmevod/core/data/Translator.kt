// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request

/**
 * Tłumaczy opisy, których JustWatch nie ma w wybranym języku (podaje wtedy angielski – patrz
 * [Title.overviewForeign]). Darmowy, publiczny adres tłumacza Google bez klucza i bez bibliotek
 * Google – wysyłany jest tylko tekst opisu. Tak samo robi komputer (desktop/src/main/translate.js).
 * Gdy tłumacz nie odpowie, opis zostaje pusty z overviewForeign = true, a ekran pokazuje
 * „Brak opisu w wybranym języku”.
 */
class Translator(private val http: OkHttpClient) {
    private val cache = object : LinkedHashMap<String, String>(64, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, String>?) = size > 300
    }
    private val limit = Semaphore(4)

    suspend fun translate(text: String, language: String): String? {
        val tl = language.substringBefore('-').lowercase()
        val key = "$tl:$text"
        synchronized(cache) { cache[key] }?.let { return it }
        val url = API.toHttpUrl().newBuilder()
            .addQueryParameter("client", "gtx").addQueryParameter("sl", "auto")
            .addQueryParameter("tl", tl).addQueryParameter("dt", "t").addQueryParameter("q", text)
            .build()
        val out = limit.withPermit {
            withContext(Dispatchers.IO) {
                runCatching {
                    http.newCall(Request.Builder().url(url).build()).execute().use { res ->
                        if (res.isSuccessful) parse(res.body.string()) else null
                    }
                }.getOrNull()
            }
        } ?: return null
        synchronized(cache) { cache[key] = out }
        return out
    }

    /** Opisy z [Title.overviewForeign] w [language]; pozostałe tytuły bez zmian. */
    suspend fun localize(titles: List<Title>, language: String): List<Title> = coroutineScope {
        titles.map { t ->
            async {
                if (!t.overviewForeign) t
                else translate(t.overview, language)?.let { t.copy(overview = it, overviewForeign = false) }
                    ?: t.copy(overview = "")
            }
        }.awaitAll()
    }

    companion object {
        const val API = "https://translate.googleapis.com/translate_a/single"
        private val json = Json { ignoreUnknownKeys = true }

        /** Odpowiedź [[["tłumaczenie","oryginał",…],…],…] -> sklejone zdania. */
        fun parse(text: String): String? = runCatching {
            val parts = (json.parseToJsonElement(text) as JsonArray)[0] as JsonArray
            parts.joinToString("") { ((it as JsonArray)[0] as? JsonPrimitive)?.contentOrNull.orEmpty() }
        }.getOrNull()?.trim()?.ifEmpty { null }
    }
}
