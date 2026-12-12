// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core

import android.app.Application
import android.os.Build
import android.provider.Settings
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.watchmevod.core.data.Apps
import app.watchmevod.core.data.ContinueItem
import app.watchmevod.core.data.InstalledApp
import app.watchmevod.core.data.JustWatch
import app.watchmevod.core.data.JustWatchException
import app.watchmevod.core.data.Offers
import app.watchmevod.core.data.Prefs
import app.watchmevod.core.data.Provider
import app.watchmevod.core.data.Service
import app.watchmevod.core.data.Services
import app.watchmevod.core.data.SharedText
import app.watchmevod.core.data.SyncClient
import app.watchmevod.core.data.SyncException
import app.watchmevod.core.data.SyncLink
import app.watchmevod.core.data.SyncState
import app.watchmevod.core.data.Title
import app.watchmevod.core.data.TvSettings
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

enum class Screen { START, SEARCH, SETTINGS }

data class SearchState(
    val query: String = "",
    val loading: Boolean = false,
    val results: List<Title> = emptyList(),
    val error: String? = null,
    val searched: Boolean = false,
    val onlyMine: Boolean = false,
)

data class UiState(
    val screen: Screen = Screen.START,
    val services: List<Service> = emptyList(),
    val installed: Map<String, InstalledApp> = emptyMap(),
    val logos: Map<String, String> = emptyMap(),
    val settings: TvSettings? = null,
    val search: SearchState = SearchState(),
    val syncBusy: Boolean = false,
    val syncMessage: String? = null,
    val message: String? = null,
    /** „Oglądaj dalej” z komputera (puste bez połączenia). */
    val cont: List<ContinueItem> = emptyList(),
) {
    /** Moje platformy: wybrane albo (dopóki nikt nie wybrał) zainstalowane aplikacje serwisów. */
    val mine: Set<String> get() = settings?.myPlatforms ?: installed.keys

    /** „Oglądaj dalej” do pokazania: najwyżej N pozycji z jednego serwisu, kolejność z komputera. */
    val contVisible: List<ContinueItem> get() = limitPerService(cont, settings?.continuePerService ?: 3)
}

fun limitPerService(items: List<ContinueItem>, max: Int): List<ContinueItem> {
    val n = max.coerceIn(1, 5)
    val count = HashMap<String, Int>()
    return items.filter { (count[it.serviceId] ?: 0) < n && run { count[it.serviceId] = (count[it.serviceId] ?: 0) + 1; true } }
}

class AppState(app: Application) : AndroidViewModel(app) {
    private val http = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()
    private val prefs = Prefs(app)
    private val apps = Apps(app)
    private val sync = SyncClient(http)
    private val justWatch = JustWatch(http) { _state.value.services }

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state

    private var messageJob: Job? = null
    private var searchJob: Job? = null
    /** Ostatnia lista „oglądaj dalej” – widoczna od razu po starcie, zanim odpowie komputer. */
    private val contFile = java.io.File(app.filesDir, "continue.json")

    init {
        val services = Services.parse(app.assets.open("services.json").bufferedReader().use { it.readText() })
        _state.update { it.copy(services = services) }
        runCatching { sync.parseContinue(contFile.readText()) }.getOrNull()?.let { c -> _state.update { it.copy(cont = c) } }
        viewModelScope.launch { prefs.flow.collect { s -> _state.update { it.copy(settings = s) } } }
        refreshApps()
        viewModelScope.launch {
            syncNow(quiet = true)
            loadLogos()
        }
    }

    // ---------- ekrany ----------

    fun show(screen: Screen) = _state.update { it.copy(screen = screen) }

    fun toast(text: String) {
        _state.update { it.copy(message = text) }
        messageJob?.cancel()
        messageJob = viewModelScope.launch {
            delay(4500)
            _state.update { it.copy(message = null) }
        }
    }

    /** Po powrocie do aplikacji: ktoś mógł doinstalować serwis albo zmienić ustawienia na komputerze. */
    fun onResume() {
        refreshApps()
        viewModelScope.launch { syncNow(quiet = true) }
    }

    private fun refreshApps() {
        viewModelScope.launch(kotlinx.coroutines.Dispatchers.Default) {
            val found = apps.scan(_state.value.services)
            _state.update { it.copy(installed = found) }
        }
    }

    private suspend fun loadLogos() {
        val s = _state.value
        val country = s.settings?.region ?: "PL"
        val icons = runCatching { justWatch.packageIcons(country) }.getOrDefault(emptyMap())
        val logos = s.services.associate { svc ->
            val path = svc.justwatch.firstNotNullOfOrNull { icons[it] }
            svc.id to (JustWatch.imageUrl(path, "s166", "png") ?: svc.logoUrl)
        }.filterValues { it != null }.mapValues { it.value!! }
        _state.update { it.copy(logos = logos) }
    }

    // ---------- kafelki ----------

    fun openService(service: Service) {
        val app = _state.value.installed[service.id]
        if (apps.launch(app)) return
        notInstalled(service)
    }

    private fun notInstalled(service: Service) {
        val where = apps.deviceName
        if (apps.openStore(service)) toast("${service.name}: nie ma tej aplikacji na $where – otwieram Sklep Google Play.")
        else toast("${service.name}: nie ma tej aplikacji na $where. Zainstaluj ją ze Sklepu Google Play.")
    }

    // ---------- oglądaj dalej ----------

    /** Pozycja z „Oglądaj dalej”: odcinek/film w aplikacji serwisu, a gdy link nie zadziała – sama aplikacja. */
    fun openContinue(item: ContinueItem) {
        val s = _state.value
        val service = s.services.firstOrNull { it.id == item.serviceId } ?: return
        val app = s.installed[service.id] ?: return notInstalled(service)
        if (!apps.open(app, item.url)) toast("${service.name}: nie udało się otworzyć aplikacji.")
    }

    private suspend fun loadContinue(link: SyncLink) {
        val items = runCatching { sync.getContinue(link) }.getOrNull() ?: return
        _state.update { it.copy(cont = items) }
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { runCatching { contFile.writeText(sync.encodeContinue(items)) } }
    }

    private fun clearContinue() {
        _state.update { it.copy(cont = emptyList()) }
        contFile.delete()
    }

    // ---------- wyszukiwarka ----------

    fun setQuery(q: String) = _state.update { it.copy(search = it.search.copy(query = q)) }

    fun setOnlyMine(on: Boolean) = _state.update { it.copy(search = it.search.copy(onlyMine = on)) }

    fun search(q: String = _state.value.search.query) {
        val query = q.trim()
        if (query.isEmpty()) return
        searchJob?.cancel()
        _state.update { it.copy(search = it.search.copy(query = query, loading = true, error = null, searched = true)) }
        searchJob = viewModelScope.launch {
            val s = _state.value.settings
            try {
                val res = justWatch.search(query, s?.region ?: "PL", s?.language ?: "pl-PL")
                _state.update { it.copy(search = it.search.copy(loading = false, results = res)) }
            } catch (e: JustWatchException) {
                _state.update { it.copy(search = it.search.copy(loading = false, results = emptyList(), error = e.message)) }
            }
        }
    }

    /** Tekst udostępniony z innej aplikacji (telefon): wyszukiwarka z wyłuskanym tytułem. */
    fun searchShared(text: String?) {
        val title = SharedText.title(text) ?: return
        show(Screen.SEARCH)
        search(title)
    }

    fun visibleResults(s: UiState): List<Title> =
        if (s.search.onlyMine) s.search.results.filter { Offers.availableOnMine(it.providers, s.mine) } else s.search.results

    /** Oferta z wyszukiwarki: film w aplikacji serwisu, a gdy link nie zadziała – sama aplikacja. */
    fun openProvider(title: Title, p: Provider) {
        val s = _state.value
        val service = p.serviceId?.let { id -> s.services.firstOrNull { it.id == id } }
        if (service == null) {
            toast("${p.name}: tego serwisu nie ma jeszcze w WatchMeVod.")
            return
        }
        val app = s.installed[service.id] ?: return notInstalled(service)
        val url = p.url ?: Services.searchUrl(service, title.title)
        if (!apps.open(app, url)) toast("${service.name}: nie udało się otworzyć aplikacji.")
    }

    // ---------- ustawienia ----------

    fun toggleMine(id: String) {
        val now = _state.value.mine
        val next = if (id in now) now - id else now + id
        viewModelScope.launch {
            prefs.update(myPlatforms = next)
            pushToPc()
        }
    }

    fun setRegion(region: String) = viewModelScope.launch {
        prefs.update(region = region)
        pushToPc()
        loadLogos()
    }

    fun setContinuePerService(n: Int) = viewModelScope.launch {
        prefs.update(continuePerService = n)
        pushToPc()
    }

    fun setLanguage(language: String) = viewModelScope.launch {
        prefs.update(language = language)
        pushToPc()
    }

    // ---------- komputer ----------

    private fun deviceName(): String {
        val ctx = getApplication<Application>()
        val name = runCatching { Settings.Global.getString(ctx.contentResolver, "device_name") }.getOrNull()
        return (name?.takeIf { it.isNotBlank() } ?: "${Build.MANUFACTURER} ${Build.MODEL}").take(60)
    }

    fun pair(address: String, code: String) {
        val hp = SyncClient.parseAddress(address)
        if (hp == null) {
            _state.update { it.copy(syncMessage = "Wpisz adres komputera, np. 192.168.1.20 (port 47800 dopisze się sam).") }
            return
        }
        if (!Regex("""\d{6}""").matches(code.trim())) {
            _state.update { it.copy(syncMessage = "Kod ma 6 cyfr – widać go na komputerze w Ustawienia → Synchronizacja z TV.") }
            return
        }
        val (host, port) = hp
        viewModelScope.launch {
            _state.update { it.copy(syncBusy = true, syncMessage = "Łączę z $host:$port…") }
            try {
                val info = runCatching { sync.info(host, port) }.getOrNull()
                val (token, remote) = sync.pair(host, port, code, deviceName())
                val pcName = info?.host?.takeIf { it.isNotBlank() } ?: host
                prefs.setSync(SyncLink(host, port, token, pcName))
                prefs.applyRemote(remote)
                _state.update { it.copy(syncBusy = false, syncMessage = "Połączono z komputerem $pcName. Ustawienia pobrane.") }
                loadContinue(SyncLink(host, port, token, pcName))
                loadLogos()
            } catch (e: SyncException) {
                _state.update { it.copy(syncBusy = false, syncMessage = e.message) }
            }
        }
    }

    fun unpair() = viewModelScope.launch {
        prefs.setSync(null)
        clearContinue()
        _state.update { it.copy(syncMessage = "Rozłączono. Ustawienia zostały na tym urządzeniu.") }
    }

    /** Ostatni zapis wygrywa: nowszy stan z komputera zapisujemy, nowszy z TV wysyłamy. */
    suspend fun syncNow(quiet: Boolean = false) {
        val local = prefs.get()
        val link = local.sync ?: return
        if (!quiet) _state.update { it.copy(syncBusy = true, syncMessage = "Synchronizuję…") }
        try {
            val remote = sync.getState(link)
            val mine = local.myPlatforms
            when {
                remote.updatedAt > local.updatedAt -> prefs.applyRemote(remote)
                local.updatedAt > remote.updatedAt && mine != null -> {
                    val answer = sync.putState(link, SyncState(1, local.updatedAt, mine.toList(), local.region, local.language, local.continuePerService))
                    SyncClient.newer(SyncState(updatedAt = local.updatedAt), answer)?.let { prefs.applyRemote(it) }
                }
            }
            if (!quiet) _state.update { it.copy(syncBusy = false, syncMessage = "Ustawienia zgodne z komputerem ${link.pcName}.") }
            loadContinue(link)
        } catch (e: SyncException) {
            if (e.unauthorized) {
                prefs.setSync(null)
                clearContinue()
            }
            _state.update { it.copy(syncBusy = false, syncMessage = if (quiet && !e.unauthorized) it.syncMessage else e.message) }
        }
    }

    fun syncNowAsync() = viewModelScope.launch { syncNow() }

    private suspend fun pushToPc() {
        if (prefs.get().sync != null) syncNow(quiet = true)
    }
}
