// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import app.watchmevod.core.tr

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/*
 * Synchronizacja z serwerem WatchMeVod Sync (protokół 2, shared/sync-protocol-v2.md).
 * Urządzenie trzyma pełną kopię rekordów u siebie (cloud.json) i działa bez serwera.
 * Telefon i telewizor zapisują tylko ustawienia (s:...); „Oglądaj dalej” liczą z rekordów komputera.
 */

/** Rekord: klucz, wartość, czas zmiany (zegar serwera), urządzenie, numer na serwerze. */
@Serializable
data class Rec(
    val k: String,
    val v: JsonElement? = null,
    val t: Long,
    val d: String = "",
    val del: Boolean = false,
    val s: Long = 0,
)

@Serializable
data class CloudData(
    val urls: List<String> = emptyList(),
    val serverId: String? = null,
    val serverName: String? = null,
    val token: String? = null,
    val deviceId: String? = null,
    val userName: String? = null,
    /** Id konta i czy to administrator (null = jeszcze nie wiadomo – urządzenie zalogowane przed 26.24.0). */
    val userId: String? = null,
    val admin: Boolean? = null,
    val cursor: Long = 0,
    val offset: Long = 0,
    val first: Boolean = true,
    val lastSync: Long = 0,
    val records: Map<String, Rec> = emptyMap(),
    /** Zmiany spoza ustawień (własne strony), które czekają na wysłanie. */
    val pending: List<Rec> = emptyList(),
) {
    val loggedIn: Boolean get() = token != null && urls.isNotEmpty()
}

@Serializable
data class ServerInfo(
    val app: String = "",
    val protocol: Int = 0,
    val version: String = "",
    val serverId: String = "",
    val name: String = "",
    val setup: Boolean = false,
    val urls: List<String> = emptyList(),
    val time: Long = 0,
)

@Serializable
data class CloudUser(val id: String = "", val name: String = "", val admin: Boolean = false)

/** Konto domownika na liście administratora (`GET /v2/admin/users`). */
@Serializable
data class AdminUser(val id: String = "", val name: String = "", val admin: Boolean = false, val createdAt: Long = 0, val devices: Int = 0)

@Serializable
private data class AdminUsers(val users: List<AdminUser> = emptyList())

@Serializable
private data class MeResult(val user: CloudUser = CloudUser())

@Serializable
data class LoginResult(val token: String = "", val deviceId: String = "", val user: CloudUser = CloudUser(), val pending: Boolean = false, val key: JsonObject? = null)

@Serializable
data class LinkStart(val pollId: String, val userCode: String, val expiresIn: Int = 600, val interval: Int = 3)

@Serializable
data class LinkCheck(val deviceName: String = "", val kind: String = "", val userCode: String = "", val pub: String? = null)

@Serializable
private data class SyncResponse(val cursor: Long, val full: Boolean = false, val changes: List<Rec> = emptyList(), val time: Long = 0, val deviceId: String = "")

@Serializable
private data class ErrorBody(val error: String = "")

class CloudException(val code: String, val status: Int = 0) : Exception(code) {
    val unauthorized get() = status == 401

    /** Komunikat dla użytkownika. */
    val text: String
        get() = when (code) {
            "network" -> tr("No connection to the server. The app keeps working with the saved data.")
            "bad_address" -> tr("That doesn’t look like a server address, e.g. 192.168.1.20 or https://wmv.yourdomain.com.")
            "not_wmv" -> tr("There is no WatchMeVod Sync server at this address.")
            "other_server" -> tr("A different WatchMeVod Sync server answers at this address.")
            "needs_setup" -> tr("The server has no accounts yet. Create one in the server panel in a browser.")
            "bad_credentials" -> tr("Wrong account name or password.")
            "too_many_attempts" -> tr("Too many failed attempts. Try again in 15 minutes.")
            "unauthorized" -> tr("The server signed this device out. Connect it again.")
            "bad_code" -> tr("No such code, or it has expired.")
            "expired" -> tr("The code has expired. Generate a new one.")
            "bad_username" -> tr("The name may contain letters, digits, dots, dashes and underscores (up to 40).")
            "weak_password" -> tr("The password needs at least 8 characters.")
            "user_exists" -> tr("An account with this name already exists.")
            "cannot_delete_self" -> tr("You can’t delete the account you are signed in with.")
            "forbidden" -> tr("Only an administrator can do this.")
            else -> tr("The server answered with an error ({code}).", "code" to code)
        }
}

/** Ustawienia, które telefon i TV wymieniają z serwerem. */
data class LocalSettings(
    val myPlatforms: Set<String>?,
    val region: String,
    val language: String,
    val continuePerService: Int,
    val updatedAt: Long,
)

/** Zmiany ustawień z serwera do zapisania lokalnie (null = bez zmian). */
data class RemoteSettings(
    val myPlatforms: List<String>? = null,
    val region: String? = null,
    val language: String? = null,
    val continuePerService: Int? = null,
    val updatedAt: Long = 0,
) {
    val isEmpty get() = myPlatforms == null && region == null && language == null && continuePerService == null
}

object CloudRecords {
    val json = Json { ignoreUnknownKeys = true; encodeDefaults = false; explicitNulls = false }

    fun wins(a: Rec, b: Rec?): Boolean = b == null || if (a.t != b.t) a.t > b.t else a.d > b.d

    /** Ustawienia urządzenia jako wartości rekordów (bez „moich platform”, dopóki nikt ich nie wybrał). */
    fun settingValues(s: LocalSettings): Map<String, JsonElement> = buildMap {
        s.myPlatforms?.let { put("s:myPlatforms", JsonArray(it.sorted().map(::JsonPrimitive))) }
        put("s:region", JsonPrimitive(s.region))
        put("s:language", JsonPrimitive(s.language))
        put("s:continuePerService", JsonPrimitive(s.continuePerService))
    }

    private fun same(a: JsonElement?, b: JsonElement?): Boolean {
        // Lista platform bez znaczenia kolejności (komputer trzyma kolejność z services.json).
        if (a is JsonArray && b is JsonArray) return a.map { it.toString() }.sorted() == b.map { it.toString() }.sorted()
        return a == b
    }

    /**
     * Zmiany do wysłania. Pierwsza synchronizacja: tylko ustawienia zmienione kiedyś na tym urządzeniu,
     * z czasem tej zmiany – nowe urządzenie z domyślnymi ustawieniami niczego nie nadpisze.
     */
    fun changes(local: LocalSettings, records: Map<String, Rec>, now: Long, first: Boolean): List<Rec> {
        val out = ArrayList<Rec>()
        for ((k, v) in settingValues(local)) {
            val cur = records[k]
            if (cur != null && !cur.del && same(cur.v, v)) continue
            if (first) {
                if (local.updatedAt > 0 && (cur == null || local.updatedAt > cur.t)) out += Rec(k, v, local.updatedAt)
            } else {
                out += Rec(k, v, now)
            }
        }
        return out
    }

    /** Scala odpowiedź serwera. Zwraca nowy zbiór i rekordy, które wygrały (do zastosowania lokalnie). */
    fun merge(records: Map<String, Rec>, sent: List<Rec>, me: String, incoming: List<Rec>, full: Boolean): Pair<Map<String, Rec>, List<Rec>> {
        val out = records.toMutableMap()
        for (c in sent) {
            val mine = c.copy(d = me)
            if (wins(mine, out[c.k])) out[c.k] = mine
        }
        if (full) {
            val keep = incoming.map { it.k }.toSet() + sent.map { it.k }
            out.keys.retainAll(keep)
        }
        val winners = incoming.filter { wins(it, out[it.k]) }
        for (r in winners) out[r.k] = r
        return out to winners
    }

    /** Ustawienia z rekordów, które wygrały. */
    fun remoteSettings(winners: List<Rec>): RemoteSettings {
        var r = RemoteSettings()
        for (w in winners) {
            if (w.del) continue
            val v = w.v ?: continue
            r = when (w.k) {
                "s:myPlatforms" -> (v as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull }?.let { r.copy(myPlatforms = it) } ?: r
                "s:region" -> (v as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.takeIf { it.length <= 10 }?.let { r.copy(region = it) } ?: r
                "s:language" -> (v as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull?.takeIf { it.length <= 10 }?.let { r.copy(language = it) } ?: r
                "s:continuePerService" -> (v as? JsonPrimitive)?.longOrNull?.takeIf { it in 1..5 }?.let { r.copy(continuePerService = it.toInt()) } ?: r
                else -> r
            }
            if (w.k.startsWith("s:") && w.t > r.updatedAt) r = r.copy(updatedAt = w.t)
        }
        return r
    }

    /**
     * Własne strony z komputera (rekordy s:site:<id>, zob. desktop/src/main/sites.js). Na telefonie i TV
     * otwierają się w przeglądarce. Tylko http(s) i identyfikatory site-…
     */
    fun customSites(records: Map<String, Rec>): List<Service> = records.values
        .filter { !it.del && it.k.startsWith("s:site:") }
        .sortedBy { it.t }
        .mapNotNull { r ->
            val id = r.k.removePrefix("s:site:").takeIf { Regex("^site-[a-z0-9]{6,16}$").matches(it) } ?: return@mapNotNull null
            val o = r.v as? JsonObject ?: return@mapNotNull null
            val url = o.str("url")?.takeIf { it.startsWith("https://") || it.startsWith("http://") } ?: return@mapNotNull null
            val name = o.str("name")?.trim()?.take(40)?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val color = o.str("color")?.takeIf { Regex("^#[0-9A-Fa-f]{6}$").matches(it) } ?: "#7C4DFF"
            // icon: favicon ≥ 96 px znaleziony przez komputer albo serwer (site-icon.js); bez niego – litery
            val icon = o.str("icon")?.takeIf { (it.startsWith("https://") || it.startsWith("http://")) && it.length <= 600 }
            Service(id = id, name = name, color = color, home = url, custom = true, logoUrl = icon)
        }

    // ---------- „Oglądaj dalej” z rekordów: ten sam algorytm co desktop/src/main/continue.js ----------

    private data class Raw(
        val key: String, val source: String, val serviceId: String, val url: String, val title: String?, val subtitle: String?,
        val image: String?, val position: Double?, val duration: Double?, val progress: Double?, val updatedAt: Long,
    )

    private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull
    private fun JsonObject.num(k: String) = (this[k] as? JsonPrimitive)?.doubleOrNull

    private fun raw(o: JsonObject, key: String, source: String): Raw? {
        val url = o.str("url")?.takeIf { it.startsWith("https://") } ?: return null
        val sid = o.str("serviceId") ?: return null
        return Raw(
            key, source, sid, url, o.str("title"), o.str("subtitle"), o.str("image")?.takeIf { it.startsWith("https://") },
            o.num("position"), o.num("duration"), o.num("progress")?.takeIf { it in 0.0..1.0 }, o.num("updatedAt")?.toLong() ?: 0,
        )
    }

    /**
     * [library] – pozycje z własnego Plex/Jellyfin pobrane na tym urządzeniu (MediaLibrary.resume): adresy http
     * są tu dozwolone (Twój serwer); wyłącza je s:continueAccount:<id>, ukryte wracają jak historia.
     */
    fun continueList(records: Map<String, Rec>, limit: Int = 30, library: List<ContinueItem> = emptyList()): List<ContinueItem> {
        fun value(k: String) = records[k]?.takeIf { !it.del }?.v
        val perMax = (value("s:continuePerService") as? JsonPrimitive)?.longOrNull?.takeIf { it in 1..5 }?.toInt() ?: 3
        val history = (value("s:continueHistory") as? JsonPrimitive)?.booleanOrNull != false
        val all = ArrayList<Raw>()
        val hidden = HashMap<String, Long>()
        for (r in records.values) {
            if (r.del) continue
            val v = r.v ?: continue
            when {
                r.k.startsWith("c:") && history -> (v as? JsonObject)?.let { raw(it, r.k.substring(2), "history") }?.let(all::add)
                r.k.startsWith("i:") -> {
                    val sid = r.k.substring(2)
                    if ((value("s:continueAccount:$sid") as? JsonPrimitive)?.booleanOrNull == false) continue
                    val items = runCatching { v.jsonObject["items"]?.jsonArray }.getOrNull() ?: continue
                    for (it in items) (it as? JsonObject)?.let { o -> raw(o, o.str("key") ?: return@let null, "account") }?.let(all::add)
                }
                r.k.startsWith("h:") -> (v as? JsonPrimitive)?.longOrNull?.let { hidden[r.k.substring(2)] = it }
            }
        }
        for (x in library) {
            if ((value("s:continueAccount:${x.serviceId}") as? JsonPrimitive)?.booleanOrNull == false) continue
            all += Raw(x.key, "library", x.serviceId, x.url, x.title, x.subtitle, x.image, null, null, x.progress, x.updatedAt)
        }
        all.sortByDescending { it.updatedAt }
        fun titleKey(x: Raw) = "${x.serviceId}|${x.title.orEmpty().trim().lowercase()}"
        val seenKey = HashSet<String>()
        val seenTitle = HashSet<String>()
        val per = HashMap<String, Int>()
        val out = ArrayList<ContinueItem>()
        for (it in all) {
            val h = hidden[it.key]
            if (h != null && (it.source == "account" || it.updatedAt <= h)) continue
            if (it.key in seenKey) continue
            if (!it.title.isNullOrEmpty() && titleKey(it) in seenTitle) continue
            if ((per[it.serviceId] ?: 0) >= perMax) continue
            per[it.serviceId] = (per[it.serviceId] ?: 0) + 1
            seenKey += it.key
            if (!it.title.isNullOrEmpty()) seenTitle += titleKey(it)
            val progress = it.progress ?: it.duration?.takeIf { d -> d > 0 }?.let { d -> minOf(1.0, (it.position ?: 0.0) / d) }
            out += ContinueItem(it.key, it.serviceId, it.title, it.subtitle, it.image, resumeUrl(it.serviceId, it.url, it.position), progress, it.updatedAt)
            if (out.size >= limit) break
        }
        return out
    }

    /** YouTube wznawia od sekundy z adresu; inne serwisy pamiętają miejsce na koncie. */
    fun resumeUrl(serviceId: String, url: String, position: Double?): String {
        if (serviceId != "youtube" || position == null || position <= 0) return url
        val hashAt = url.indexOf('#')
        val base = if (hashAt >= 0) url.substring(0, hashAt) else url
        val q = base.indexOf('?')
        val path = if (q >= 0) base.substring(0, q) else base
        val params = (if (q >= 0) base.substring(q + 1).split('&') else emptyList()).filter { it.isNotEmpty() && !it.startsWith("t=") }
        return path + "?" + (params + "t=${position.toLong()}s").joinToString("&")
    }

    // ---------- adresy ----------

    fun normalizeUrl(text: String): String? {
        var t = text.trim().trimEnd('/')
        if (t.isEmpty()) return null
        if (!t.startsWith("http://", true) && !t.startsWith("https://", true)) t = "http://$t"
        val m = Regex("""^(https?)://([A-Za-z0-9.\-]+|\[[0-9A-Fa-f:]+\])(?::(\d{1,5}))?$""").matchEntire(t) ?: return null
        val scheme = m.groupValues[1].lowercase()
        val host = m.groupValues[2].lowercase()
        val port = m.groupValues[3].toIntOrNull()
        if (port != null && port !in 1..65535) return null
        return when {
            port != null -> "$scheme://$host:$port"
            scheme == "http" -> "http://$host:47800"
            else -> "https://$host"
        }
    }

    fun isLocal(url: String): Boolean {
        val host = url.substringAfter("://").substringBefore(':').substringBefore('/')
        return Regex("""^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)""").containsMatchIn(host) ||
            host.endsWith(".local") || host.endsWith(".lan") || host == "localhost" || !host.contains('.')
    }

    /** Najpierw lokalne (w domu), potem pozostałe; adresy, które przed chwilą nie odpowiadały – na koniec. */
    fun order(urls: List<String>, failed: Set<String> = emptySet()): List<String> {
        val u = urls.mapNotNull(::normalizeUrl).distinct()
        val fresh = u.filter { it !in failed }
        val stale = u.filter { it in failed }
        return fresh.filter(::isLocal) + fresh.filterNot(::isLocal) + stale.filter(::isLocal) + stale.filterNot(::isLocal)
    }

    fun parseUrls(text: String): List<String> = text.split(Regex("""[\s,]+""")).mapNotNull(::normalizeUrl).distinct()

    // ---------- dwa pola: adres lokalny i zewnętrzny ----------

    /** Wpis z pola: bez schematu lokalny dostaje http:// (port 47800, gdy go nie podano), zewnętrzny https://. */
    fun field(text: String, external: Boolean): String {
        val t = text.trim()
        if (t.isEmpty() || t.startsWith("http://", true) || t.startsWith("https://", true)) return t
        return (if (external) "https://" else "http://") + t
    }

    /** Czy pole ma wpis, którego nie da się użyć (np. literówka w porcie). */
    fun badField(text: String, external: Boolean): Boolean = text.isNotBlank() && normalizeUrl(field(text, external)) == null

    /** Adresy z obu pól (najpierw lokalny) – w formacie, który przyjmują login, linkStart i setUrls. */
    fun joinFields(local: String, external: String): String =
        listOf(field(local, false), field(external, true)).filter { it.isNotEmpty() }.joinToString(", ")

    /** Zapisane adresy rozłożone na pola, bez domyślnego schematu (port zostaje). */
    fun splitFields(urls: List<String>): Pair<String, String> {
        val u = urls.mapNotNull(::normalizeUrl)
        val local = u.firstOrNull(::isLocal)?.removePrefix("http://") ?: ""
        val external = u.firstOrNull { !isLocal(it) }?.removePrefix("https://") ?: ""
        return local to external
    }
}

/** Połączenie z serwerem i zapis kopii rekordów na urządzeniu. */
class CloudSync(http: OkHttpClient, private val file: File, private val now: () -> Long = System::currentTimeMillis) {
    private val json = CloudRecords.json
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val local = http.newBuilder().connectTimeout(2, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS).build()
    private val remote = http.newBuilder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS).build()
    private val failed = ConcurrentHashMap<String, Long>()
    private val syncMutex = Mutex()
    private val saveLock = Any()

    @Volatile
    var data: CloudData = load()
        private set

    /** Adres, pod którym serwer ostatnio odpowiedział. */
    @Volatile
    var usingUrl: String? = null
        private set

    private fun load(): CloudData = runCatching { json.decodeFromString(CloudData.serializer(), file.readText()) }.getOrDefault(CloudData())

    private fun save(d: CloudData) = synchronized(saveLock) {
        data = d
        val tmp = File(file.path + ".tmp")
        tmp.writeText(json.encodeToString(CloudData.serializer(), d))
        if (!tmp.renameTo(file)) {
            file.delete()
            tmp.renameTo(file)
        }
    }

    private inline fun <T> decode(code: String = "bad_response", block: () -> T): T = try {
        block()
    } catch (e: CloudException) {
        throw e
    } catch (e: Exception) {
        throw CloudException(code)
    }

    private suspend fun request(url: String, method: String, path: String, body: String?, token: String?, readTimeoutSec: Long? = null): String = withContext(Dispatchers.IO) {
        val b = Request.Builder().url(url + path)
        if (token != null) b.header("Authorization", "Bearer $token")
        if (method != "GET") b.method(method, (body ?: "{}").toRequestBody(jsonType))
        val baseClient = if (CloudRecords.isLocal(url)) local else remote
        val client = if (readTimeoutSec != null) baseClient.newBuilder().readTimeout(readTimeoutSec, TimeUnit.SECONDS).build() else baseClient
        try {
            client.newCall(b.build()).execute().use { res ->
                val text = res.body.string()
                if (res.isSuccessful) text
                else throw CloudException(runCatching { json.decodeFromString(ErrorBody.serializer(), text).error }.getOrDefault("").ifEmpty { "http_${res.code}" }, res.code)
            }
        } catch (e: IOException) {
            throw CloudException("network")
        }
    }

    /** Pierwszy działający adres tego samego serwera: w domu lokalny, poza domem domena. */
    private suspend fun call(method: String, path: String, body: String?, auth: Boolean = true, readTimeoutSec: Long? = null): String {
        val d = data
        val skip = failed.filterValues { now() - it < 5 * 60_000 }.keys
        var last = CloudException("bad_address")
        for (url in CloudRecords.order(d.urls, skip)) {
            try {
                if (url != usingUrl && d.serverId != null) {
                    val info = decode("not_wmv") { json.decodeFromString(ServerInfo.serializer(), request(url, "GET", "/v2/info", null, null)) }
                    if (info.serverId != d.serverId) throw CloudException("other_server")
                }
                val out = request(url, method, path, body, if (auth) d.token else null, readTimeoutSec)
                failed.remove(url)
                usingUrl = url
                return out
            } catch (e: CloudException) {
                last = e
                if (e.code != "network" && e.code != "other_server") throw e
                failed[url] = now()
            }
        }
        usingUrl = null
        throw last
    }

    /** Oceny odcinków serialu z serwera synchronizacji (oficjalne zbiory IMDb + tytuły JustWatch). */
    suspend fun episodes(imdbId: String, jwId: String?, country: String, language: String): EpisodesData {
        if (!data.loggedIn) throw CloudException("unauthorized")
        val q = buildString {
            append("/v2/episodes?imdb=").append(java.net.URLEncoder.encode(imdbId, "UTF-8"))
            append("&country=").append(java.net.URLEncoder.encode(country, "UTF-8"))
            append("&language=").append(java.net.URLEncoder.encode(language, "UTF-8"))
            if (!jwId.isNullOrBlank()) append("&jw=").append(java.net.URLEncoder.encode(jwId, "UTF-8"))
        }
        return decode("bad_response") { json.decodeFromString(EpisodesData.serializer(), call("GET", q, null, readTimeoutSec = 25L)) }
    }

    /** Sprawdza adres(y) wpisane przez użytkownika. Zwraca informację o serwerze i adres, który odpowiedział. */
    suspend fun probe(text: String): Pair<ServerInfo, String> {
        val urls = CloudRecords.parseUrls(text)
        if (urls.isEmpty()) throw CloudException("bad_address")
        var last = CloudException("network")
        for (url in CloudRecords.order(urls)) {
            try {
                val info = decode("not_wmv") { json.decodeFromString(ServerInfo.serializer(), request(url, "GET", "/v2/info", null, null)) }
                if (info.app != "WatchMeVod-Sync") throw CloudException("not_wmv")
                return info to url
            } catch (e: CloudException) {
                last = e
            }
        }
        throw last
    }

    private fun adopt(info: ServerInfo, typed: String, r: LoginResult) {
        val urls = (CloudRecords.parseUrls(typed) + info.urls.mapNotNull(CloudRecords::normalizeUrl)).distinct()
        val prev = data
        // Inny serwer albo konto: uzgadnianie od zera (ustawienia urządzenia zostają).
        val fresh = prev.serverId != info.serverId || prev.userName?.lowercase() != r.user.name.lowercase()
        val base = if (fresh) CloudData() else prev
        save(base.copy(urls = urls, serverId = info.serverId, serverName = info.name, token = r.token, deviceId = r.deviceId, userName = r.user.name,
            userId = r.user.id.ifEmpty { null }, admin = r.user.admin))
    }

    suspend fun login(address: String, username: String, password: String, deviceName: String, kind: String) {
        val (info, url) = probe(address)
        if (info.setup) throw CloudException("needs_setup")
        val body = """{"username":${JsonPrimitive(username.trim())},"password":${JsonPrimitive(password)},"deviceName":${JsonPrimitive(deviceName)},"kind":${JsonPrimitive(kind)}}"""
        val r = decode { json.decodeFromString(LoginResult.serializer(), request(url, "POST", "/v2/login", body, null)) }
        usingUrl = url
        adopt(info, address, r)
    }

    /** Łączenie kodem (telewizor): kod do pokazania i adres do kodu QR. */
    suspend fun linkStart(address: String, deviceName: String, kind: String, pub: String? = null): Triple<LinkStart, ServerInfo, String> {
        val (info, url) = probe(address)
        if (info.setup) throw CloudException("needs_setup")
        val body = """{"deviceName":${JsonPrimitive(deviceName)},"kind":${JsonPrimitive(kind)},"pub":${JsonPrimitive(pub)}}"""
        val l = decode { json.decodeFromString(LinkStart.serializer(), request(url, "POST", "/v2/link/start", body, null)) }
        return Triple(l, info, url)
    }

    /** null = jeszcze nikt nie zatwierdził. Po zatwierdzeniu urządzenie jest zalogowane (wynik ma kopertę `key`, jeśli była). */
    suspend fun linkPoll(info: ServerInfo, url: String, address: String, pollId: String): LoginResult? {
        val text = request(url, "POST", "/v2/link/poll", """{"pollId":${JsonPrimitive(pollId)}}""", null)
        val r = decode { json.decodeFromString(LoginResult.serializer(), text) }
        if (r.pending || r.token.isEmpty()) return null
        usingUrl = url
        adopt(info, address, r)
        return r
    }

    suspend fun linkCheck(code: String): LinkCheck =
        decode { json.decodeFromString(LinkCheck.serializer(), call("POST", "/v2/link/check", """{"userCode":${JsonPrimitive(code)}}""")) }

    suspend fun linkApprove(code: String, key: JsonObject? = null) {
        call("POST", "/v2/link/approve", """{"userCode":${JsonPrimitive(code)}${if (key != null) ",\"key\":$key" else ""}}""")
    }

    fun setUrls(text: String) {
        val urls = CloudRecords.parseUrls(text)
        if (urls.isEmpty()) throw CloudException("bad_address")
        failed.clear()
        save(data.copy(urls = urls))
    }

    /** Wylogowanie: token znika, kopia rekordów zostaje (lista „Oglądaj dalej” do ponownego połączenia). */
    suspend fun logout(remote: Boolean = true) {
        if (remote && data.token != null) runCatching { call("POST", "/v2/logout", "{}") }
        save(data.copy(token = null, deviceId = null, first = true, cursor = 0))
        usingUrl = null
    }

    /** Jeden cykl: wysyła zmiany ustawień urządzenia, pobiera cudze. Zwraca ustawienia do zapisania lokalnie. */
    suspend fun sync(local: LocalSettings): RemoteSettings = syncMutex.withLock {
        val d = data
        if (!d.loggedIn) return@withLock RemoteSettings()
        val sent = CloudRecords.changes(local, d.records, now() + d.offset, d.first)
        val changes = sent.filter { c -> d.pending.none { it.k == c.k } } + d.pending
        val body = buildString {
            append("""{"cursor":""").append(if (d.first) 0 else d.cursor).append(""","changes":""")
            append(json.encodeToString(kotlinx.serialization.builtins.ListSerializer(Rec.serializer()), changes))
            append('}')
        }
        val res = try {
            decode { json.decodeFromString(SyncResponse.serializer(), call("POST", "/v2/sync", body)) }
        } catch (e: CloudException) {
            if (e.unauthorized) logout(remote = false)
            throw e
        }
        // Bieżące dane: w trakcie wysyłania mogła dojść kolejna zmiana strony albo wylogowanie.
        val cur = data
        if (!cur.loggedIn) return@withLock RemoteSettings()
        val (records, winners) = CloudRecords.merge(cur.records, changes, d.deviceId ?: res.deviceId, res.changes, res.full)
        val left = cur.pending.filter { p -> changes.none { it.k == p.k && it.t == p.t } }
        save(cur.copy(records = records + left.associateBy { it.k }, pending = left, cursor = res.cursor, offset = res.time - now(), first = false, lastSync = now()))
        return@withLock CloudRecords.remoteSettings(winners)
    }

    /** Najnowsza wersja aplikacji [app] (tv | phone | pc) wgrana na serwer. */
    suspend fun updateInfo(app: String): UpdateInfo =
        decode { json.decodeFromString(UpdateInfo.serializer(), call("GET", "/v2/updates/$app", null)) }

    /** Pobiera plik wersji [version] do [dest] (adres, który ostatnio odpowiedział); [onProgress] = pobrane bajty. */
    suspend fun downloadUpdate(app: String, version: String, dest: File, onProgress: (Long) -> Unit) = withContext(Dispatchers.IO) {
        val url = usingUrl ?: throw CloudException("network")
        val client = remote.newBuilder().readTimeout(60, TimeUnit.SECONDS).build()
        val req = Request.Builder().url("$url/v2/updates/$app/$version").header("Authorization", "Bearer ${data.token}").build()
        try {
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) throw CloudException("http_${res.code}", res.code)
                dest.parentFile?.mkdirs()
                val tmp = File(dest.path + ".part")
                res.body.byteStream().use { input ->
                    tmp.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        var total = 0L
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                            total += n
                            onProgress(total)
                        }
                    }
                }
                if (!tmp.renameTo(dest)) throw CloudException("network")
            }
        } catch (e: IOException) {
            throw CloudException("network")
        }
    }

    /** Kim jest to urządzenie (`GET /v2/me`): zapamiętuje id konta i czy to administrator. */
    suspend fun refreshMe() {
        val me = decode { json.decodeFromString(MeResult.serializer(), call("GET", "/v2/me", null)) }.user
        if (data.token != null) save(data.copy(userId = me.id.ifEmpty { null }, admin = me.admin, userName = me.name.ifEmpty { data.userName }))
    }

    // --- konta domowników (tylko administrator) ---
    suspend fun users(): List<AdminUser> =
        decode { json.decodeFromString(AdminUsers.serializer(), call("GET", "/v2/admin/users", null)) }.users

    suspend fun addUser(name: String, password: String, admin: Boolean) {
        call("POST", "/v2/admin/users", """{"username":${JsonPrimitive(name.trim())},"password":${JsonPrimitive(password)},"admin":$admin}""")
    }

    suspend fun setUserPassword(id: String, password: String) {
        call("POST", "/v2/admin/users/$id/password", """{"password":${JsonPrimitive(password)}}""")
    }

    suspend fun deleteUser(id: String) {
        call("DELETE", "/v2/admin/users/$id", null)
    }

    fun continueList(library: List<ContinueItem> = emptyList()): List<ContinueItem> = CloudRecords.continueList(data.records, library = library)

    fun customSites(): List<Service> = if (data.loggedIn) CloudRecords.customSites(data.records) else emptyList()

    /** Zapakowany hasłem klucz danych konta (`GET /v2/keyring`); null, gdy komputer jeszcze go nie założył. */
    suspend fun keyring(): JsonObject? {
        val o = decode { json.parseToJsonElement(call("GET", "/v2/keyring", null)).jsonObject }
        return o["keyring"] as? JsonObject
    }

    /**
     * Zakłada klucz konta (`PUT /v2/keyring`), gdy konto go jeszcze nie ma. Serwer sprawdza [password];
     * wyjątek „keyring_exists”, gdy w międzyczasie założyło go inne urządzenie.
     */
    suspend fun putKeyring(ring: JsonObject, password: String) {
        call("PUT", "/v2/keyring", JsonObject(mapOf("keyring" to ring, "password" to JsonPrimitive(password))).toString())
    }

    /** Adres i zaszyfrowane logowanie Plex/Jellyfin wpisane na tym urządzeniu (rekordy jak z komputera). */
    fun putLibrary(id: String, local: String?, remote: String?, sealed: JsonObject) {
        val urls = JsonObject(listOfNotNull(local?.let { "local" to JsonPrimitive(it) }, remote?.let { "remote" to JsonPrimitive(it) }).toMap())
        queue(Rec("s:serviceUrl:$id", urls, now() + data.offset))
        queue(Rec("x:lib:$id", sealed, now() + data.offset))
    }

    fun forgetLibrary(id: String) = queue(Rec("x:lib:$id", null, now() + data.offset, del = true))

    /** Zapisane adresy serwera (w domu, poza domem) z s:serviceUrl:<id>. */
    fun libraryUrls(id: String): Pair<String, String> {
        val v = data.records["s:serviceUrl:$id"]?.takeIf { !it.del }?.v
        fun f(k: String) = when (v) {
            is JsonPrimitive -> if (k == "local") v.contentOrNull else null
            is JsonObject -> (v[k] as? JsonPrimitive)?.contentOrNull
            else -> null
        }?.let(LibraryMatch::normalizeServer).orEmpty()
        return f("local") to f("remote")
    }

    /** Zapisuje własną stronę (nowa albo zmieniona) – od razu lokalnie, na serwer przy najbliższej synchronizacji. */
    fun putSite(id: String, name: String, url: String, color: String, icon: String? = null) {
        val v = JsonObject(
            mapOf("name" to JsonPrimitive(name), "url" to JsonPrimitive(url), "color" to JsonPrimitive(color)) +
                (if (icon != null) mapOf("icon" to JsonPrimitive(icon)) else emptyMap()),
        )
        queue(Rec("s:site:$id", v, now() + data.offset))
    }

    /** Ostra ikona strony (favicon ≥ 96 px) szukana przez serwer: `GET /v2/web/siteicon`; null, gdy nie ma albo serwer starszy. */
    suspend fun siteIcon(url: String): String? = runCatching {
        val o = json.parseToJsonElement(call("GET", "/v2/web/siteicon?url=" + java.net.URLEncoder.encode(url, "UTF-8"), null)).jsonObject
        (o["icon"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.startsWith("https://") || it.startsWith("http://") }
    }.getOrNull()

    fun removeSite(id: String) = queue(Rec("s:site:$id", null, now() + data.offset, del = true))

    private fun queue(r: Rec) {
        val d = data
        save(d.copy(records = d.records + (r.k to r.copy(d = d.deviceId.orEmpty())), pending = d.pending.filter { it.k != r.k } + r))
    }

    /** Zaszyfrowane logowanie x:<id> z kopii rekordów. */
    fun sealedLogin(id: String): JsonObject? = data.records["x:$id"]?.takeIf { !it.del }?.v as? JsonObject

    /** Serwery Plex/Jellyfin z adresem (s:serviceUrl:<id>) i logowaniem z komputera (x:lib:<id>, klucz [dek]). */
    fun libraryServers(dek: ByteArray?): List<LibServer> {
        if (!data.loggedIn || dek == null) return emptyList()
        return listOf("jellyfin", "plex").mapNotNull { id ->
            val bases = LibraryMatch.bases(data.records["s:serviceUrl:$id"]?.takeIf { !it.del }?.v).takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val sealed = sealedLogin("lib:$id") ?: return@mapNotNull null
            val auth = WebCrypto.libraryLogin(dek, id, sealed) ?: return@mapNotNull null
            LibServer(id, bases, auth)
        }
    }

    /** Czy jest co najmniej jeden serwer z adresem i zapisanym logowaniem (bez odszyfrowania). */
    fun hasLibrary(): Boolean = libraryIds().isNotEmpty()

    /** Serwery z adresem i zapisanym logowaniem (bez odszyfrowania). */
    fun libraryIds(): List<String> = if (!data.loggedIn) emptyList() else listOf("jellyfin", "plex").filter { id ->
        data.records["s:serviceUrl:$id"]?.let { !it.del } == true && sealedLogin("lib:$id") != null
    }
}
