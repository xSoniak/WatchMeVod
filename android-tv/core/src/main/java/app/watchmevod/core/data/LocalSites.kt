// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Własne strony bez serwera synchronizacji: zapisane tylko na tym urządzeniu (sites.json).
 * Po pierwszym zalogowaniu do serwera przechodzą na serwer (AppState.moveLocalSites) i ten plik znika.
 */
class LocalSites(private val file: File) {
    @Serializable
    data class Site(val id: String, val name: String, val url: String, val color: String, val icon: String? = null)

    private val json = Json { ignoreUnknownKeys = true }
    private var cache: List<Site>? = null

    fun all(): List<Site> = cache ?: runCatching {
        json.decodeFromString(ListSerializer(Site.serializer()), file.readText())
    }.getOrDefault(emptyList())
        .filter { Regex("^site-[a-z0-9]{6,16}$").matches(it.id) && (it.url.startsWith("https://") || it.url.startsWith("http://")) }
        .also { cache = it }

    fun services(fromPc: Boolean = false): List<Service> = all().map {
        Service(id = it.id, name = it.name, color = it.color, home = it.url, custom = true, logoUrl = it.icon, fromPc = fromPc)
    }

    /** Cała lista naraz (kopia stron z komputera). */
    fun replace(list: List<Site>) = save(list)

    fun put(site: Site) = save(all().filter { it.id != site.id } + site)

    fun remove(id: String) = save(all().filter { it.id != id })

    fun clear() {
        cache = emptyList()
        file.delete()
    }

    private fun save(list: List<Site>) {
        cache = list
        val tmp = File(file.path + ".tmp")
        tmp.writeText(json.encodeToString(ListSerializer(Site.serializer()), list))
        tmp.renameTo(file)
    }

    companion object {
        /**
         * Ikona strony bez serwera: apple-touch-icon (zwykle 180 px) z głównego adresu strony.
         * Mniejszych faviconów nie bierzemy – kafelek z literami wygląda lepiej niż rozmyta ikonka.
         */
        suspend fun touchIcon(http: OkHttpClient, home: String): String? = withContext(Dispatchers.IO) {
            val host = Sites.hostOf(home).ifEmpty { return@withContext null }
            val scheme = if (home.startsWith("http://")) "http" else "https"
            val client = http.newBuilder().callTimeout(6, TimeUnit.SECONDS).build()
            for (path in listOf("/apple-touch-icon.png", "/apple-touch-icon-precomposed.png")) {
                val url = "$scheme://$host$path"
                val ok = runCatching {
                    client.newCall(Request.Builder().url(url).build()).execute().use { r ->
                        r.isSuccessful && r.header("Content-Type").orEmpty().startsWith("image/") && (r.body.contentLength().let { it < 0 || it > 1500 })
                    }
                }.getOrDefault(false)
                if (ok) return@withContext url
            }
            null
        }
    }
}
