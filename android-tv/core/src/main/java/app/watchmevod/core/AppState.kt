// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core

import app.watchmevod.core.data.LocalSites
import app.watchmevod.core.data.LibItem
import app.watchmevod.core.data.LibServer
import app.watchmevod.core.data.LibError
import app.watchmevod.core.data.LibLoginException
import app.watchmevod.core.data.PlexLogin
import app.watchmevod.core.data.MediaLibrary
import app.watchmevod.core.data.LibraryMatch
import android.app.Application
import android.os.Build
import android.provider.Settings
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.watchmevod.core.data.Apps
import app.watchmevod.core.data.CloudException
import app.watchmevod.core.data.CloudSync
import app.watchmevod.core.data.LocalSettings
import app.watchmevod.core.data.ServerInfo
import app.watchmevod.core.data.ContinueItem
import app.watchmevod.core.data.EpisodesData
import app.watchmevod.core.data.EpisodesException
import app.watchmevod.core.data.EpisodesLoader
import app.watchmevod.core.data.InstalledApp
import app.watchmevod.core.data.JustWatch
import app.watchmevod.core.data.JustWatchException
import app.watchmevod.core.data.KeyVault
import app.watchmevod.core.data.WebCookie
import app.watchmevod.core.data.WebCrypto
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
import app.watchmevod.core.data.Tonight
import app.watchmevod.core.data.ApkInstaller
import app.watchmevod.core.data.AppVersions
import app.watchmevod.core.data.UpdateInfo
import app.watchmevod.core.data.TonightCard
import app.watchmevod.core.data.Translator
import app.watchmevod.core.data.TonightFilter
import app.watchmevod.core.data.TvSettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import java.util.concurrent.TimeUnit

enum class Screen { START, TONIGHT, SEARCH, SETTINGS }

/**
 * Zakładka „Na wieczór”: losowanie z kryteriami albo „dla dwojga” (dwa wpisane tytuły → podobne do obu).
 * Wynik to talia (domyślnie 5 kart, ustawienie 3/5/10/15); [index] = karta na wierzchu.
 */
data class TonightState(
    val mode: String = "random",
    val filter: TonightFilter = TonightFilter(),
    val loading: Boolean = false,
    val error: String? = null,
    val deck: List<TonightCard> = emptyList(),
    val index: Int = 0,
    /** Dla dwojga: wpisany tekst, podpowiedzi z JustWatch i wybrany tytuł – osobno dla osoby 1 i 2. */
    val query: List<String> = listOf("", ""),
    val suggestions: List<List<Title>> = listOf(emptyList(), emptyList()),
    val picked: List<Title?> = listOf(null, null),
    val suggesting: Int = -1,
    /** Para tytułów, z której jest obecna talia „dla dwojga” – wtedy przycisk daje inne propozycje. */
    val pairKey: String? = null,
)


data class SearchState(
    val query: String = "",
    val loading: Boolean = false,
    val results: List<Title> = emptyList(),
    val error: String? = null,
    val searched: Boolean = false,
    val onlyMine: Boolean = false,
    /** Plex/Jellyfin: przełącznik „Też na moim Plex / Jellyfin”, widoczny, gdy jest serwer z logowaniem z komputera. */
    val libraryAvailable: Boolean = false,
    val withLibrary: Boolean = true,
    val libraryLoading: Boolean = false,
    val library: List<LibItem> = emptyList(),
    val libraryErrors: List<LibError> = emptyList(),
)

/** Wyniki do pokazania: wynik JustWatch z pasującymi pozycjami z biblioteki + pozycje tylko z biblioteki. */
data class SearchView(
    val rows: List<Pair<Title, List<LibItem>>>,
    val libOnly: List<LibItem>,
    val hidden: Int,
) {
    val count get() = rows.size + libOnly.size
}

data class EpisodesDialogState(
    val title: Title,
    val loading: Boolean = true,
    val data: EpisodesData? = null,
    val error: String? = null,
)

data class UiState(
    val screen: Screen = Screen.START,
    val services: List<Service> = emptyList(),
    val installed: Map<String, InstalledApp> = emptyMap(),
    val logos: Map<String, String> = emptyMap(),
    val settings: TvSettings? = null,
    val search: SearchState = SearchState(),
    val episodes: EpisodesDialogState? = null,
    val tonight: TonightState = TonightState(),
    val syncBusy: Boolean = false,
    val syncMessage: String? = null,
    /** Komunikat serwera synchronizacji (osobno od połączenia bezpośrednio z komputerem). */
    val cloudMessage: String? = null,
    /** Karta „Twój Jellyfin” (telefon): trwa logowanie / komunikat. */
    val libBusy: Boolean = false,
    val libMessage: String? = null,
    /** Licznik udanych połączeń Jellyfin – formularz na telefonie się wtedy zamyka. */
    val libSaved: Int = 0,
    /** Której karty dotyczy libMessage: „jellyfin” albo „plex”. */
    val libFor: String = "jellyfin",
    val message: String? = null,
    /** „Oglądaj dalej” z komputera (puste bez połączenia). */
    val cont: List<ContinueItem> = emptyList(),
    /** Serwer synchronizacji (protokół 2); null = nie zalogowano. */
    val cloud: CloudView? = null,
    /** Łączenie kodem w toku (telewizor): kod do pokazania i adres do kodu QR. */
    val link: LinkView? = null,
    val users: UsersView = UsersView(),
    val update: UpdateView = UpdateView(),
) {
    /** Moje platformy: wybrane albo (dopóki nikt nie wybrał) zainstalowane aplikacje serwisów, plus własne strony. */
    val mine: Set<String> get() = (settings?.myPlatforms ?: installed.keys) + services.filter { it.custom }.map { it.id }

    /** „Oglądaj dalej” do pokazania: najwyżej N pozycji z jednego serwisu, kolejność z komputera. */
    val contVisible: List<ContinueItem> get() = limitPerService(cont, settings?.continuePerService ?: 3)
}

data class CloudView(
    val serverName: String,
    val userName: String,
    val urls: List<String>,
    val usingUrl: String?,
    val lastSync: Long,
    /** Jest serwer Plex/Jellyfin z logowaniem z komputera (wyszukiwarka może sprawdzać bibliotekę). */
    val library: Boolean = false,
    /** Jellyfin: adresy z s:serviceUrl:jellyfin i czy jest zapisane logowanie (x:lib:jellyfin). */
    val jellyfin: LibSetup = LibSetup(),
    val plex: LibSetup = LibSetup(),
    /** To urządzenie ma klucz konta (logowanie hasłem albo kod z hasłem). */
    val hasKey: Boolean = false,
    /** Konto administratora: na telefonie karta „Konta domowników”. */
    val admin: Boolean = false,
    val userId: String? = null,
)

/**
 * Karta „Aktualizacje”: wersja tego urządzenia, najnowsza na serwerze, postęp pobierania (0–1) i komunikat.
 * [ready] = pobrany i sprawdzony plik czeka na instalację (np. po zgodzie na instalowanie aplikacji).
 */
data class UpdateView(
    val current: String = "",
    val busy: Boolean = false,
    val latest: String? = null,
    val progress: Float? = null,
    val message: String? = null,
    /** Serwer ma nowszą wersję niż zainstalowana – pokazujemy „Pobierz i zainstaluj”. */
    val available: Boolean = false,
)

/** Karta „Konta domowników” (administrator): lista kont, trwa operacja, komunikat. */
data class UsersView(
    val list: List<app.watchmevod.core.data.AdminUser> = emptyList(),
    val loaded: Boolean = false,
    val busy: Boolean = false,
    val message: String? = null,
    /** Licznik dodanych kont – formularz się wtedy czyści. */
    val added: Int = 0,
)

data class LibSetup(val local: String = "", val remote: String = "", val signedIn: Boolean = false)

data class LinkView(val code: String, val qrUrl: String, val expiresAt: Long)

/** Akcje serwera synchronizacji dla ekranów ustawień (TV i telefon). */
data class CloudActions(
    val login: (address: String, username: String, password: String) -> Unit,
    val linkStart: (address: String) -> Unit,
    val linkCancel: () -> Unit,
    val approve: (code: String) -> Unit,
    val setUrls: (text: String) -> Unit,
    val logout: () -> Unit,
    /** Logowanie do Jellyfin wpisane na tym urządzeniu: adres w domu, poza domem, użytkownik, hasło, hasło konta (gdy brak klucza). */
    val libraryConnect: (local: String, remote: String, user: String, password: String, accountPassword: String) -> Unit = { _, _, _, _, _ -> },
    /** Logowanie do Plex przez stronę plex.tv (PIN); argument: hasło konta, gdy urządzenie nie zna klucza. */
    val plexConnect: (accountPassword: String) -> Unit = {},
    val plexCancel: () -> Unit = {},
    /** Zapomina logowanie „jellyfin” albo „plex” na wszystkich urządzeniach. */
    val libraryForget: (id: String) -> Unit = {},
    /** Zapamiętane adresy (podpowiedź w polach po wylogowaniu). */
    val savedUrls: List<String>,
    /** Konta domowników (administrator): odśwież listę, dodaj, nowe hasło, usuń. */
    val usersLoad: () -> Unit = {},
    val userAdd: (name: String, password: String, admin: Boolean) -> Unit = { _, _, _ -> },
    val userPassword: (id: String, password: String) -> Unit = { _, _ -> },
    val userDelete: (id: String) -> Unit = {},
)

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
    private val cloud = CloudSync(http, java.io.File(app.filesDir, "cloud.json"))
    /** Własne strony bez serwera – tylko na tym urządzeniu; po zalogowaniu przechodzą na serwer. */
    private val localSites = LocalSites(java.io.File(app.filesDir, "sites.json"))
    /** Kopia stron z komputera połączonego bez serwera (tylko do odczytu, odświeżana przy synchronizacji). */
    private val pcSites = LocalSites(java.io.File(app.filesDir, "pc-sites.json"))
    private var linkJob: Job? = null
    /** Klucz do logowań z komputera (tylko telewizor zalogowany hasłem). */
    private val vault = KeyVault(java.io.File(app.filesDir, "weblogins.key"))

    /** Telewizor: wbudowana przeglądarka (id, nazwa, adres) → czy się otworzyła. null = przeglądarka systemowa. */
    var webOpener: ((id: String, name: String, url: String) -> Boolean)? = null
    /** Pozycja z Plex/Jellyfin: (nazwa, adres, localStorage do wpisania) – przeglądarka w aplikacji. */
    var libraryOpener: ((name: String, url: String, storage: Map<String, String>) -> Boolean)? = null
    private val mediaLibrary = MediaLibrary(http)
    private var libJob: Job? = null
    private var plexJob: Job? = null

    /** Stały identyfikator tej instalacji dla plex.tv (X-Plex-Client-Identifier). */
    private val plexLogin by lazy {
        val f = java.io.File(app.filesDir, "plex-client-id")
        val id = runCatching { f.readText().trim() }.getOrNull()?.takeIf { it.length >= 16 }
            ?: java.util.UUID.randomUUID().toString().also { runCatching { f.writeText(it) } }
        PlexLogin(http, id)
    }
    private var libServers: List<LibServer> = emptyList()
    /** „Oglądaj dalej” z własnego Plex/Jellyfin (pobrane na tym urządzeniu, tylko w pamięci). */
    private var libCont: List<app.watchmevod.core.data.LibContinue> = emptyList()
    private var libContAt = 0L
    @Volatile private var foreground = false
    /** Ostatnia próba synchronizacji (udana lub nie) – żeby nie łączyć się częściej niż trzeba. */
    @Volatile private var lastSyncAt = 0L
    private val justWatch = JustWatch(http) { _state.value.services }
    private val episodesLoader = EpisodesLoader(http, cloud, justWatch)
    private var episodesJob: Job? = null
    private val translator = Translator(http)

    /** Opisy kart, których JustWatch nie ma w wybranym języku, tłumaczone przed pokazaniem talii. */
    private suspend fun localize(deck: List<TonightCard>, language: String): List<TonightCard> =
        translator.localize(deck.map { it.title }, language).let { ts -> deck.mapIndexed { i, c -> c.copy(title = ts[i]) } }

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state

    private var messageJob: Job? = null
    private var searchJob: Job? = null
    /** Ostatnia lista „oglądaj dalej” – widoczna od razu po starcie, zanim odpowie komputer. */
    private val contFile = java.io.File(app.filesDir, "continue.json")

    /** Serwisy z services.json; własne strony z serwera synchronizacji dochodzą w allServices(). */
    private var baseServices: List<Service> = emptyList()
    private fun allServices(): List<Service> = baseServices + sites()

    /** Własne strony: z serwera, gdy urządzenie jest zalogowane, inaczej zapisane na tym urządzeniu. */
    private fun sites(): List<Service> {
        if (cloud.data.loggedIn) return cloud.customSites()
        val own = localSites.services()
        return pcSites.services(fromPc = true).filter { pc -> own.none { it.home == pc.home } } + own
    }

    init {
        _state.update { it.copy(update = UpdateView(current = currentVersion())) }
        // Błąd albo przerwanie instalacji zgłoszone przez system.
        viewModelScope.launch {
            ApkInstaller.failure.collect { f ->
                if (f != null) updateSet {
                    it.copy(busy = false, progress = null,
                        message = if (f == "aborted") tr("Installation cancelled. Press “Download and install” to try again.") else tr("The installation failed: {error}", "error" to f))
                }
            }
        }
        baseServices = Services.parse(app.assets.open("services.json").bufferedReader().use { it.readText() })
        _state.update { it.copy(services = allServices()) }
        if (cloud.data.loggedIn) _state.update { it.copy(cont = cloud.continueList(libCont.map { c -> c.item }), cloud = cloudView(), services = allServices()) }
        else runCatching { sync.parseContinue(contFile.readText()) }.getOrNull()?.let { c -> _state.update { it.copy(cont = c) } }
        viewModelScope.launch { prefs.flow.collect { s -> _state.update { it.copy(settings = s, search = it.search.copy(withLibrary = s.searchLibrary)) } } }
        refreshApps()
        viewModelScope.launch {
            // Urządzenie połączone przed tą wersją: podpowiedź o synchronizacji już mu niepotrzebna.
            prefs.get().let { p -> if (!p.syncHintDone && (cloud.data.loggedIn || p.sync != null)) prefs.setSyncHintDone() }
            syncNow(quiet = true)
            loadLogos()
        }
        // Serwer: tylko gdy aplikacja jest na ekranie – w Wi-Fi co minutę, na danych komórkowych co 5 minut.
        viewModelScope.launch {
            while (true) {
                delay(60_000)
                if (foreground && cloud.data.loggedIn && System.currentTimeMillis() - lastSyncAt >= syncEvery() - 5_000) syncNow(quiet = true)
            }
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
        foreground = true
        refreshApps()
        // Krótki powrót (np. z aplikacji serwisu, obrót ekranu) nie łączy się drugi raz z rzędu.
        if (System.currentTimeMillis() - lastSyncAt >= 30_000) viewModelScope.launch { syncNow(quiet = true) }
    }

    /** Sieć płatna za dane (komórkowa, hotspot): rzadsza synchronizacja w tle ekranu. */
    private fun metered(): Boolean = runCatching {
        getApplication<Application>().getSystemService(android.net.ConnectivityManager::class.java)?.isActiveNetworkMetered ?: false
    }.getOrDefault(false)

    private fun syncEvery(): Long = if (metered()) 5 * 60_000L else 60_000L

    fun onPause() {
        foreground = false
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
        // Strony dodane bez ikony (np. przed 26.16.0): raz na uruchomienie pytamy serwer o ostry favicon.
        if (cloud.data.loggedIn) {
            s.services.filter { it.custom && it.logoUrl == null && iconTried.add(it.id) }.forEach { svc ->
                val home = svc.home ?: return@forEach
                viewModelScope.launch { findSiteIcon(svc.id, home) }
            }
        }
    }

    private val iconTried = mutableSetOf<String>()

    // ---------- kafelki ----------

    fun openService(service: Service) {
        if (service.custom) return openWebsite(service, service.home)
        val app = _state.value.installed[service.id]
        if (apps.launch(app)) return
        notInstalled(service)
    }

    /** Własna strona (dodana na komputerze): na TV we wbudowanej przeglądarce, na telefonie w systemowej. */
    private fun openWebsite(service: Service, url: String?) {
        val noBrowser = { toast(tr("{name}: no web browser on {where} to open the website.", "name" to service.name, "where" to apps.deviceName)) }
        if (url == null) return noBrowser()
        val opener = webOpener ?: return run { if (!apps.openWeb(url)) noBrowser() }
        viewModelScope.launch {
            runCatching { importLogin(service.id) }
            if (!opener(service.id, service.name, url) && !apps.openWeb(url)) noBrowser()
        }
    }

    /** Logowanie do strony z komputera (x:<id>) – tylko gdy tej strony nie ma jeszcze zalogowanej tutaj. */
    private suspend fun importLogin(id: String) {
        val sealed = cloud.sealedLogin(id) ?: return
        val dek = withContext(Dispatchers.IO) { vault.load() } ?: return
        val list = withContext(Dispatchers.Default) { WebCrypto.cookies(dek, id, sealed) } ?: return
        val cm = android.webkit.CookieManager.getInstance() // wyjątek, gdy system nie ma WebView
        val now = System.currentTimeMillis() / 1000.0
        val live = list.filter { (it.expirationDate ?: Double.MAX_VALUE) > now }
        val present = { c: WebCookie -> cm.getCookie(c.url)?.split(';')?.map { it.substringBefore('=').trim() }?.toSet().orEmpty() }
        if (live.isEmpty() || WebCrypto.alreadySignedIn(live, present)) return
        for (c in live) cm.setCookie(c.url, c.header())
        cm.flush()
    }

    /** Po logowaniu hasłem: klucz konta (logowania do stron, biblioteka Plex/Jellyfin), zapisany w Android Keystore. */
    private suspend fun storeWebKey(password: String) = withContext(Dispatchers.Default) {
        runCatching { vault.save(accountKey(password)) }.onFailure { vault.clear() }
    }

    /**
     * Klucz danych konta z hasła. Konto bez klucza (nikt nie logował się jeszcze na komputerze) dostaje nowy –
     * serwer sprawdza hasło, zanim go przyjmie. CloudException „bad_credentials” przy złym haśle.
     */
    private suspend fun accountKey(password: String): ByteArray {
        cloud.keyring()?.let { return WebCrypto.unwrapKey(it, password) ?: throw CloudException("bad_credentials") }
        val dek = WebCrypto.newKey()
        try {
            cloud.putKeyring(WebCrypto.wrapKey(dek, password), password)
            return dek
        } catch (e: CloudException) {
            if (e.code != "keyring_exists") throw e
        }
        val ring = cloud.keyring() ?: throw CloudException("bad_keyring")
        return WebCrypto.unwrapKey(ring, password) ?: throw CloudException("bad_credentials")
    }

    /** Logowanie do Jellyfin wpisane na telefonie – trafia zaszyfrowane na konto, jak z komputera. */
    fun libraryConnect(local: String, remote: String, user: String, password: String, accountPassword: String) {
        fun fail(text: String) = _state.update { it.copy(libBusy = false, libMessage = text, libFor = "jellyfin") }
        val l = local.trim().takeIf { it.isNotEmpty() }?.let { LibraryMatch.normalizeServer(it) ?: return fail(libText("lib_bad_address")) }
        val r = remote.trim().takeIf { it.isNotEmpty() }?.let { LibraryMatch.normalizeServer(it) ?: return fail(libText("lib_bad_address")) }
        if (l == null && r == null) return fail(libText("lib_no_address"))
        if (user.isBlank()) return fail(tr("Enter the Jellyfin user name."))
        viewModelScope.launch {
            _state.update { it.copy(libBusy = true, libMessage = tr("Connecting to Jellyfin…"), libFor = "jellyfin") }
            try {
                val dek = keyFor(accountPassword) ?: return@launch fail(tr("Enter your WatchMeVod account password."))
                val (_, auth) = mediaLibrary.jellyfinSignIn(listOfNotNull(l, r), user.trim(), password)
                val sealed = withContext(Dispatchers.Default) { WebCrypto.sealLibrary(dek, auth, System.currentTimeMillis()) }
                cloud.putLibrary("jellyfin", l, r, sealed)
                _state.update {
                    it.copy(cloud = cloudView(), libBusy = false, libSaved = it.libSaved + 1, libMessage = tr("Jellyfin connected. The search on all your devices now also looks in your library."))
                }
                syncNow(quiet = true)
            } catch (e: LibLoginException) {
                fail(libText(e.code))
            } catch (e: CloudException) {
                fail(if (e.code == "bad_credentials") tr("Wrong WatchMeVod account password.") else e.text)
            }
        }
    }

    /** Klucz konta z Keystore albo z hasła konta (zakłada go, gdy konto nie ma); null – trzeba podać hasło. */
    private suspend fun keyFor(accountPassword: String): ByteArray? =
        withContext(Dispatchers.IO) { vault.load() } ?: if (accountPassword.isEmpty()) null
        else withContext(Dispatchers.Default) { accountKey(accountPassword) }.also { runCatching { vault.save(it) } }

    /**
     * Plex bez komputera: PIN na plex.tv, strona Plex w przeglądarce (tam użytkownik się loguje i zatwierdza),
     * potem token i serwer z konta – zapis jak z komputera (x:lib:plex, s:serviceUrl:plex).
     */
    fun plexConnect(accountPassword: String) {
        plexJob?.cancel()
        plexJob = viewModelScope.launch {
            fun fail(text: String) = _state.update { it.copy(libBusy = false, libMessage = text, libFor = "plex") }
            _state.update { it.copy(libBusy = true, libMessage = tr("Opening the Plex sign-in…"), libFor = "plex") }
            try {
                val dek = keyFor(accountPassword) ?: return@launch fail(tr("Enter your WatchMeVod account password."))
                val pin = plexLogin.pin()
                if (!apps.openWeb(plexLogin.authUrl(pin))) return@launch fail(tr("No web browser on this device to sign in to Plex."))
                _state.update { it.copy(libMessage = tr("Sign in to Plex in the browser and allow WatchMeVod, then come back here.")) }
                val until = System.currentTimeMillis() + 10 * 60_000
                var token: String? = null
                while (token == null && System.currentTimeMillis() < until) {
                    delay(2000)
                    token = runCatching { plexLogin.check(pin) }.getOrNull()
                }
                if (token == null) return@launch fail(tr("The Plex sign-in has expired. Try again."))
                val server = plexLogin.servers(token).firstOrNull()
                    ?: return@launch fail(tr("There is no Plex Media Server on this Plex account."))
                val sealed = withContext(Dispatchers.Default) {
                    WebCrypto.sealLibrary(dek, app.watchmevod.core.data.LibAuth("plex", server.token, machine = server.machine), System.currentTimeMillis())
                }
                cloud.putLibrary("plex", server.local, server.remote, sealed)
                _state.update {
                    it.copy(
                        cloud = cloudView(), libBusy = false, libSaved = it.libSaved + 1,
                        libMessage = tr("Plex connected: {name}. The search on all your devices now also looks in your library.", "name" to server.name),
                    )
                }
                syncNow(quiet = true)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: LibLoginException) {
                fail(tr("Plex didn’t accept the sign-in. Try again."))
            } catch (e: CloudException) {
                fail(if (e.code == "bad_credentials") tr("Wrong WatchMeVod account password.") else e.text)
            } catch (e: Exception) {
                fail(tr("No connection to plex.tv. Check the internet and try again."))
            }
        }
    }

    fun plexCancel() {
        plexJob?.cancel()
        _state.update { it.copy(libBusy = false, libMessage = null) }
    }

    private fun libText(code: String): String = when (code) {
        "lib_bad_login" -> tr("Jellyfin didn’t accept this user name or password.")
        "lib_not_jellyfin" -> tr("There is no Jellyfin server at this address.")
        "lib_no_address" -> tr("Enter the Jellyfin address.")
        "lib_bad_address" -> tr("That doesn’t look like an address, e.g. 192.168.1.20:8096 or https://jellyfin.example.com.")
        else -> tr("Jellyfin doesn’t answer at this address. Check the address and port (usually 8096).")
    }

    fun libraryForget(id: String) {
        cloud.forgetLibrary(id)
        val name = if (id == "plex") "Plex" else "Jellyfin"
        _state.update { it.copy(cloud = cloudView(), libMessage = tr("The {name} sign-in is forgotten on all your devices.", "name" to name), libFor = id) }
        viewModelScope.launch { syncNow(quiet = true) }
    }

    private fun notInstalled(service: Service) {
        val where = apps.deviceName
        if (apps.openStore(service)) toast(tr("{name}: the app isn’t on {where} – opening Google Play.", "name" to service.name, "where" to where))
        else toast(tr("{name}: the app isn’t on {where}. Install it from Google Play.", "name" to service.name, "where" to where))
    }

    // ---------- oglądaj dalej ----------

    /** Pozycja z „Oglądaj dalej”: odcinek/film w aplikacji serwisu, a gdy link nie zadziała – sama aplikacja. */
    fun openContinue(item: ContinueItem) {
        libCont.firstOrNull { it.item.key == item.key }?.let { return openLibrary(it.lib) }
        val s = _state.value
        val service = s.services.firstOrNull { it.id == item.serviceId } ?: return
        if (service.custom) return openWebsite(service, item.url)
        val app = s.installed[service.id] ?: return notInstalled(service)
        if (!apps.open(app, item.url)) toast(tr("{name}: couldn’t open the app.", "name" to service.name))
    }

    private suspend fun loadContinue(link: SyncLink) {
        runCatching { sync.getSites(link) }.getOrNull()?.let { list ->
            if (list != pcSites.all()) {
                pcSites.replace(list)
                _state.update { it.copy(services = allServices()) }
            }
        }
        val items = runCatching { sync.getContinue(link) }.getOrNull() ?: return
        _state.update { it.copy(cont = items) }
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { runCatching { contFile.writeText(sync.encodeContinue(items)) } }
    }

    /** Koniec połączenia z komputerem: znika jego „Oglądaj dalej” i jego strony. */
    private fun clearContinue() {
        pcSites.clear()
        _state.update { it.copy(cont = emptyList(), services = allServices()) }
        contFile.delete()
    }

    // ---------- wyszukiwarka ----------

    // ---------- na wieczór ----------

    private var tonightJob: Job? = null
    private var suggestJob: Job? = null
    /** Tytuły już pokazane w losowaniu – kolejne „Losuj” ich nie powtarza (dopóki są inne). */
    private val tonightSeen = LinkedHashSet<String>()
    /** Dla dwojga: propozycje już pokazane dla danej pary tytułów i kryteriów. */
    private val pairSeen = HashMap<String, LinkedHashSet<String>>()

    private fun tonightUpdate(f: (TonightState) -> TonightState) = _state.update { it.copy(tonight = f(it.tonight)) }

    fun tonightMode(mode: String) = tonightUpdate { it.copy(mode = mode, deck = emptyList(), index = 0, error = null) }

    fun tonightFilter(f: TonightFilter) = tonightUpdate { it.copy(filter = f) }

    fun tonightIndex(i: Int) = tonightUpdate { t -> t.copy(index = i.coerceIn(0, (t.deck.size - 1).coerceAtLeast(0))) }

    /** Pakiety JustWatch (technicalName) moich platform; pusto = nic nie zaznaczono. */
    private fun tonightPackages(s: UiState): List<String> =
        s.services.filter { it.id in s.mine }.flatMap { it.justwatch }.distinct()

    fun tonightDraw() {
        val s = _state.value
        val f = s.tonight.filter.forLanguage(I18n.lang)
        val packages = tonightPackages(s)
        if (packages.isEmpty()) {
            tonightUpdate { it.copy(error = tr("Tick your platforms in Settings first – the draw only uses those."), deck = emptyList()) }
            return
        }
        tonightJob?.cancel()
        tonightUpdate { it.copy(loading = true, error = null) }
        val n = s.settings?.tonightCount ?: Tonight.DEFAULT_COUNT
        tonightJob = viewModelScope.launch {
            try {
                val country = s.settings?.region ?: "PL"
                val language = s.settings?.language ?: "pl-PL"
                val seed = (1..1_000_000).random()
                // Najpierw dobrze oceniane i znane tytuły; łagodniejszy próg tylko, gdy nowych jest za mało.
                var found = emptyList<Title>()
                for (q in Tonight.QUALITY) {
                    found = (found + justWatch.discover(f, packages, seed, country, language, q, first = maxOf(40, n * 4))).distinctBy { it.id }
                    if (Tonight.deck(found, f, s.mine, n, tonightSeen).size >= n) break
                }
                var deck = Tonight.deck(found, f, s.mine, n, skip = tonightSeen)
                if (deck.size < n) deck = (deck + Tonight.deck(found, f, s.mine, n)).distinctBy { it.title.id }.take(n)
                deck.forEach { tonightSeen.add(it.title.id) }
                while (tonightSeen.size > 300) tonightSeen.remove(tonightSeen.first())
                deck = localize(deck, language)
                tonightUpdate {
                    it.copy(loading = false, deck = deck, index = 0, pairKey = null,
                        error = if (deck.isEmpty()) tr("Nothing matches on your platforms – loosen the criteria.") else null)
                }
            } catch (e: JustWatchException) {
                tonightUpdate { it.copy(loading = false, error = e.message) }
            }
        }
    }

    fun tonightQuery(slot: Int, q: String) = tonightUpdate { t ->
        t.copy(query = t.query.toMutableList().also { it[slot] = q }, picked = t.picked.toMutableList().also { it[slot] = null })
    }

    /** Podpowiedzi tytułów do wyboru (wyszukiwarka JustWatch), dla osoby [slot]. */
    fun tonightSuggest(slot: Int) {
        val q = _state.value.tonight.query[slot].trim()
        if (q.isEmpty()) return
        val s = _state.value.settings
        suggestJob?.cancel()
        tonightUpdate { it.copy(suggesting = slot, error = null) }
        suggestJob = viewModelScope.launch {
            try {
                val res = justWatch.search(q, s?.region ?: "PL", s?.language ?: "pl-PL").take(6)
                tonightUpdate { t ->
                    t.copy(suggesting = -1, suggestions = t.suggestions.toMutableList().also { it[slot] = res },
                        error = if (res.isEmpty()) tr("No title found for “{q}”.", "q" to q) else null)
                }
            } catch (e: JustWatchException) {
                tonightUpdate { it.copy(suggesting = -1, error = e.message) }
            }
        }
    }

    fun tonightPick(slot: Int, title: Title?) = tonightUpdate { t ->
        t.copy(
            picked = t.picked.toMutableList().also { it[slot] = title },
            query = t.query.toMutableList().also { it[slot] = title?.title ?: it[slot] },
            suggestions = t.suggestions.toMutableList().also { it[slot] = emptyList() },
        )
    }

    /** Dla dwojga: podobne do obu wybranych tytułów, tylko z moich platform. */
    fun tonightPair() {
        val s = _state.value
        val (a, b) = s.tonight.picked
        if (a == null || b == null) {
            tonightUpdate { it.copy(error = tr("Pick a title for each person first.")) }
            return
        }
        val packages = tonightPackages(s)
        if (packages.isEmpty()) {
            tonightUpdate { it.copy(error = tr("Tick your platforms in Settings first – the draw only uses those."), deck = emptyList()) }
            return
        }
        val f = s.tonight.filter.forLanguage(I18n.lang)
        val country = s.settings?.region ?: "PL"
        val language = s.settings?.language ?: "pl-PL"
        tonightJob?.cancel()
        tonightUpdate { it.copy(loading = true, error = null) }
        val n = s.settings?.tonightCount ?: Tonight.DEFAULT_COUNT
        val key = pairKey(a, b, f)!!
        val seen = pairSeen.getOrPut(key) { LinkedHashSet() }
        tonightJob = viewModelScope.launch {
            try {
                // Podobne z progiem jakości; gdy nowych propozycji za mało – dobierane z łagodniejszym progiem.
                var la = emptyList<Title>()
                var lb = emptyList<Title>()
                var deck = emptyList<TonightCard>()
                for (q in Tonight.QUALITY) {
                    val (xa, xb) = coroutineScope {
                        val da = async { justWatch.similar(a.id, f, packages, country, language, q) }
                        val db = async { justWatch.similar(b.id, f, packages, country, language, q) }
                        da.await() to db.await()
                    }
                    la = (la + xa).distinctBy { it.id }
                    lb = (lb + xb).distinctBy { it.id }
                    deck = Tonight.pair(la, lb, f, s.mine, setOf(a.id, b.id), n, listOf(a, b), seen)
                    if (deck.count { it.title.id !in seen } >= n) break
                }
                // Wszystko już było: zaczynamy od nowa.
                if (deck.none { it.title.id !in seen }) seen.clear()
                deck.forEach { seen.add(it.title.id) }
                deck = localize(deck, language)
                tonightUpdate {
                    it.copy(loading = false, deck = deck, index = 0, pairKey = if (deck.isEmpty()) null else pairKey(a, b, f),
                        error = if (deck.isEmpty()) tr("Nothing similar on your platforms – try other titles or criteria.") else null)
                }
            } catch (e: JustWatchException) {
                tonightUpdate { it.copy(loading = false, error = e.message) }
            }
        }
    }

    /** Klucz pary do porównania na ekranie: te same tytuły i kryteria = „Pokaż inne propozycje”. */
    fun pairKey(a: Title?, b: Title?, f: TonightFilter): String? =
        if (a == null || b == null) null else listOf(a.id, b.id).sorted().joinToString("|") + "|" + f.key

    fun setTonightCount(n: Int) = viewModelScope.launch { prefs.setTonightCount(n) }

    /** „X” na podpowiedzi o synchronizacji: więcej się nie pokaże. */
    fun closeSyncHint() = viewModelScope.launch { prefs.setSyncHintDone() }

    fun openTonight(card: TonightCard) {
        val offer = card.offer ?: return toast(tr("{name}: not on your platforms.", "name" to card.title.title))
        openProvider(card.title, offer)
    }

    fun setQuery(q: String) = _state.update { it.copy(search = it.search.copy(query = q)) }

    fun setOnlyMine(on: Boolean) = _state.update { it.copy(search = it.search.copy(onlyMine = on)) }

    fun openEpisodes(t: Title) {
        val imdbId = t.imdbId ?: return
        episodesJob?.cancel()
        _state.update { it.copy(episodes = EpisodesDialogState(title = t, loading = true)) }
        episodesJob = viewModelScope.launch {
            val s = _state.value.settings
            try {
                val data = episodesLoader.load(imdbId, t.id, s?.region ?: "PL", s?.language ?: "pl-PL")
                _state.update { st ->
                    if (st.episodes?.title?.id == t.id) st.copy(episodes = st.episodes.copy(loading = false, data = data, error = null))
                    else st
                }
            } catch (e: EpisodesException) {
                _state.update { st ->
                    if (st.episodes?.title?.id == t.id) st.copy(episodes = st.episodes.copy(loading = false, error = e.message))
                    else st
                }
            } catch (_: Exception) {
                _state.update { st ->
                    if (st.episodes?.title?.id == t.id) st.copy(episodes = st.episodes.copy(loading = false, error = tr("Couldn’t load episode ratings – try again shortly.")))
                    else st
                }
            }
        }
    }

    fun closeEpisodes() {
        episodesJob?.cancel()
        _state.update { it.copy(episodes = null) }
    }

    fun search(q: String = _state.value.search.query) {
        val query = q.trim()
        if (query.isEmpty()) return
        searchJob?.cancel()
        libJob?.cancel()
        _state.update { it.copy(search = it.search.copy(query = query, loading = true, error = null, searched = true, library = emptyList(), libraryErrors = emptyList())) }
        // Biblioteka równolegle z JustWatch – wyniki serwisów nie czekają na serwer domowy.
        if (_state.value.search.withLibrary) searchLibrary(query)
        searchJob = viewModelScope.launch {
            val s = _state.value.settings
            try {
                val language = s?.language ?: "pl-PL"
                val res = justWatch.search(query, s?.region ?: "PL", language)
                _state.update { it.copy(search = it.search.copy(loading = false, results = res)) }
                // Wyniki od razu, przetłumaczone opisy (gdy JustWatch nie ma ich w wybranym języku) chwilę później.
                if (res.any { it.overviewForeign }) {
                    val done = translator.localize(res, language)
                    _state.update { st -> if (st.search.results === res) st.copy(search = st.search.copy(results = done)) else st }
                }
            } catch (e: JustWatchException) {
                _state.update { it.copy(search = it.search.copy(loading = false, results = emptyList(), error = e.message)) }
            }
        }
    }

    /** Równolegle z JustWatch: szuka tytułu w Plex / Jellyfin użytkownika (logowanie z komputera, odszyfrowane kluczem konta). */
    private fun searchLibrary(query: String) {
        libJob = viewModelScope.launch {
            val servers = withContext(Dispatchers.IO) { cloud.libraryServers(vault.load()) }
            libServers = servers
            _state.update { it.copy(search = it.search.copy(libraryAvailable = servers.isNotEmpty() || cloud.hasLibrary())) }
            if (servers.isEmpty()) {
                // Logowanie z komputera jest, ale to urządzenie nie ma klucza konta (połączone kodem albo
                // zalogowane przed 26.17.0): trzeba raz zalogować się hasłem.
                val locked = cloud.libraryIds().map { LibError(it, "locked") }
                _state.update { it.copy(search = it.search.copy(library = emptyList(), libraryErrors = locked)) }
                return@launch
            }
            _state.update { it.copy(search = it.search.copy(libraryLoading = true)) }
            val r = mediaLibrary.search(query, servers)
            _state.update { it.copy(search = it.search.copy(libraryLoading = false, library = r.items, libraryErrors = r.errors)) }
        }
    }

    fun setWithLibrary(on: Boolean) {
        _state.update { it.copy(search = it.search.copy(withLibrary = on, library = emptyList(), libraryErrors = emptyList())) }
        viewModelScope.launch { prefs.setSearchLibrary(on) }
        val q = _state.value.search.query
        if (on && _state.value.search.searched && q.isNotBlank()) { libJob?.cancel(); searchLibrary(q) }
    }

    fun searchView(s: UiState): SearchView {
        val lib = s.search.library
        val used = HashSet<LibItem>()
        val all = s.search.results.map { t -> t to lib.filter { LibraryMatch.same(it, t) }.also(used::addAll) }
        var rows = if (s.search.onlyMine) all.filter { it.second.isNotEmpty() || Offers.availableOnMine(it.first.providers, s.mine) } else all
        rows = rows.filter { it.second.isNotEmpty() } + rows.filter { it.second.isEmpty() } // najpierw to, co masz na serwerze
        return SearchView(rows, lib.filter { it !in used }, all.size - rows.size)
    }

    /** Dopisek do statusu wyszukiwania o bibliotece. */
    fun libraryNote(s: UiState): String {
        val parts = mutableListOf<String>()
        if (s.search.library.isNotEmpty()) parts += tr("on your server: {n}", "n" to s.search.library.size)
        for (e in s.search.libraryErrors) {
            val name = s.services.firstOrNull { it.id == e.serviceId }?.name ?: e.serviceId
            parts += when (e.error) {
                "signed_out" -> tr("{name}: the sign-in has expired – connect it again (Settings on the phone, the web panel or the computer)", "name" to name)
                "locked" -> tr("{name}: to search your library, sign out of the sync server in Settings and sign in again with your password", "name" to name)
                else -> tr("{name}: server not responding", "name" to name)
            }
        }
        return parts.joinToString("") { " · $it" }
    }

    fun openLibrary(item: LibItem) {
        // TV z aplikacją Jellyfin: tam, nie w przeglądarce (odtwarzanie, wznawianie, pilot).
        if (apps.isTv && item.serviceId == "jellyfin" && _state.value.installed["jellyfin"] != null && apps.openJellyfinItem(item.key)) return
        if (apps.isTv && item.serviceId == "plex" && _state.value.installed["plex"] != null) {
            val machine = libServers.firstOrNull { it.id == "plex" }?.auth?.machine
            if (machine != null && apps.openPlexItem(machine, item.key, item.offsetMs)) return
        }
        val auth = libServers.firstOrNull { it.id == item.serviceId }?.auth
        val name = _state.value.services.firstOrNull { it.id == item.serviceId }?.name ?: item.serviceId
        val storage = auth?.let { LibraryMatch.storage(item, it) }.orEmpty()
        val ok = libraryOpener?.invoke(name, item.url, storage) ?: apps.openWeb(item.url)
        if (!ok) toast(tr("{name}: no web browser on {where} to open the website.", "name" to name, "where" to apps.deviceName))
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
            toast(tr("{name}: this service isn’t in WatchMeVod yet.", "name" to p.name))
            return
        }
        val app = s.installed[service.id] ?: return notInstalled(service)
        val url = p.url ?: Services.searchUrl(service, title.title)
        if (!apps.open(app, url)) toast(tr("{name}: couldn’t open the app.", "name" to service.name))
    }

    // ---------- ustawienia ----------

    // ---------- własne strony (kafelek „+”) ----------

    // Strony można dodawać zawsze: z serwerem są wspólne dla urządzeń, bez niego zostają na tym urządzeniu.

    /** Zapis nowej (id = null) albo zmienionej strony. Zwraca komunikat błędu albo null. */
    fun saveSite(id: String?, name: String, address: String): String? {
        if (id != null && pcSites.all().any { it.id == id }) return tr("This website comes from the computer – change it there.")
        val url = app.watchmevod.core.data.Sites.normalizeUrl(address)
        val all = sites()
        val others = all.filter { it.id != id }
        when (app.watchmevod.core.data.Sites.check(url, if (id == null) others else others.filter { it.home == url })) {
            "bad_url" -> return tr("Enter the website address, e.g. arte.tv.")
            "exists" -> return tr("This website is already on the list.")
            "too_many" -> return tr("You can add up to 50 websites.")
        }
        val home = url!!
        val clean = app.watchmevod.core.data.Sites.cleanName(name).ifEmpty { app.watchmevod.core.data.Sites.nameFromUrl(home) }
        val old = all.firstOrNull { it.id == id }
        val color = old?.takeIf { it.home == home }?.color ?: app.watchmevod.core.data.Sites.colorFor(home)
        val icon = old?.takeIf { it.home == home }?.logoUrl
        val siteId = id ?: app.watchmevod.core.data.Sites.newId()
        if (cloud.data.loggedIn) cloud.putSite(siteId, clean, home, color, icon)
        else localSites.put(app.watchmevod.core.data.LocalSites.Site(siteId, clean, home, color, icon))
        afterSiteChange(if (id == null) tr("Added: {name}.", "name" to clean) else tr("Saved."))
        if (icon == null) viewModelScope.launch { findSiteIcon(siteId, home) }
        return null
    }

    fun removeSite(id: String) {
        if (pcSites.all().any { it.id == id }) return toast(tr("This website comes from the computer – change it there."))
        val name = sites().firstOrNull { it.id == id }?.name ?: return
        if (cloud.data.loggedIn) cloud.removeSite(id) else localSites.remove(id)
        afterSiteChange(tr("Removed: {name}.", "name" to name))
    }

    /**
     * Ostra ikona nowej strony: z serwerem szuka jej serwer (favicon ≥ 96 px, adres trafia do rekordu –
     * inne urządzenia go dostaną), bez serwera telefon sam sprawdza apple-touch-icon strony.
     */
    private suspend fun findSiteIcon(id: String, home: String) {
        if (cloud.data.loggedIn) {
            val icon = cloud.siteIcon(home) ?: return
            val cur = cloud.customSites().firstOrNull { it.id == id }?.takeIf { it.home == home } ?: return
            cloud.putSite(id, cur.name, home, cur.color, icon)
            _state.update { it.copy(services = allServices(), logos = it.logos + (id to icon)) }
            syncNow(quiet = true)
        } else {
            val icon = app.watchmevod.core.data.LocalSites.touchIcon(http, home) ?: return
            val cur = localSites.all().firstOrNull { it.id == id }?.takeIf { it.url == home } ?: return
            localSites.put(cur.copy(icon = icon))
            _state.update { it.copy(services = allServices(), logos = it.logos + (id to icon)) }
        }
    }

    /**
     * Po zalogowaniu do serwera: strony dodane wcześniej bez serwera przechodzą na serwer (bez tych,
     * które już tam są pod tym samym adresem), a kopia na urządzeniu znika – jedna wspólna lista.
     */
    private suspend fun moveLocalSites() {
        val local = localSites.all()
        if (local.isEmpty()) return
        val onServer = cloud.customSites()
        var free = app.watchmevod.core.data.Sites.MAX_SITES - onServer.size
        for (x in local) {
            if (onServer.any { it.home == x.url } || free <= 0) continue
            cloud.putSite(x.id, x.name, x.url, x.color, x.icon)
            free--
        }
        localSites.clear()
        _state.update { it.copy(services = allServices()) }
        syncNow(quiet = true)
        // Strony bez ikony: teraz poszuka jej serwer (ostre favicony ≥ 96 px).
        for (x in local) if (x.icon == null && cloud.customSites().any { it.id == x.id }) findSiteIcon(x.id, x.url)
    }

    private fun afterSiteChange(message: String) {
        _state.update { it.copy(services = allServices()) }
        toast(message)
        viewModelScope.launch { syncNow(quiet = true) }
    }

    fun toggleMine(id: String) {
        val now = _state.value.mine.filterNot { it.startsWith("site-") }.toSet() // własne strony są zawsze „moje”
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
            _state.update { it.copy(syncMessage = tr("Enter the computer’s address, e.g. 192.168.1.20 (port 47800 is added for you).")) }
            return
        }
        if (!Regex("""\d{6}""").matches(code.trim())) {
            _state.update { it.copy(syncMessage = tr("The code has 6 digits – you’ll find it on the computer in Settings → Sync.")) }
            return
        }
        val (host, port) = hp
        viewModelScope.launch {
            _state.update { it.copy(syncBusy = true, syncMessage = tr("Connecting to {addr}…", "addr" to "$host:$port")) }
            try {
                val info = runCatching { sync.info(host, port) }.getOrNull()
                val (token, remote) = sync.pair(host, port, code, deviceName())
                val pcName = info?.host?.takeIf { it.isNotBlank() } ?: host
                prefs.setSync(SyncLink(host, port, token, pcName))
                prefs.applyRemote(remote)
                _state.update { it.copy(syncBusy = false, syncMessage = tr("Connected to the computer {name}. Settings downloaded.", "name" to pcName)) }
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
        _state.update { it.copy(syncMessage = tr("Disconnected. The settings stay on this device.")) }
    }

    /** Ostatni zapis wygrywa: nowszy stan z komputera zapisujemy, nowszy z TV wysyłamy. */
    suspend fun syncNow(quiet: Boolean = false) {
        lastSyncAt = System.currentTimeMillis()
        if (cloud.data.loggedIn) return cloudSync(quiet)
        val local = prefs.get()
        val link = local.sync ?: return
        if (!quiet) _state.update { it.copy(syncBusy = true, syncMessage = tr("Syncing…")) }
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
            if (!quiet) _state.update { it.copy(syncBusy = false, syncMessage = tr("Settings match the computer {name}.", "name" to link.pcName)) }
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
        if (cloud.data.loggedIn || prefs.get().sync != null) syncNow(quiet = true)
    }

    // ---------- serwer synchronizacji (protokół 2) ----------

    private fun cloudView(): CloudView? {
        val d = cloud.data
        if (!d.loggedIn) return null
        fun setup(id: String) = cloud.libraryUrls(id).let { (l, r) -> LibSetup(l, r, cloud.sealedLogin("lib:$id") != null) }
        return CloudView(
            d.serverName ?: "WatchMeVod Sync", d.userName.orEmpty(), d.urls, cloud.usingUrl, d.lastSync, cloud.hasLibrary(),
            setup("jellyfin"), setup("plex"), vault.exists(), d.admin == true, d.userId,
        )
    }

    private val kind: String get() = if (apps.isTv) "tv" else "phone"

    private suspend fun cloudSync(quiet: Boolean) {
        if (!quiet) _state.update { it.copy(syncBusy = true, cloudMessage = tr("Syncing…")) }
        try {
            val p = prefs.get()
            val remote = cloud.sync(LocalSettings(p.myPlatforms, p.region, p.language, p.continuePerService, p.updatedAt))
            prefs.applyCloud(remote)
            // Urządzenie zalogowane przed 26.24.0 nie wie, czy konto to administrator.
            if (cloud.data.admin == null) runCatching { cloud.refreshMe() }
            _state.update {
                it.copy(cont = cloud.continueList(libCont.map { c -> c.item }), cloud = cloudView(), syncBusy = false, services = allServices(),
                    cloudMessage = if (quiet) it.cloudMessage else tr("Settings match the server."))
            }
            if (remote.region != null) loadLogos()
            refreshLibraryContinue(force = !quiet)
        } catch (e: CloudException) {
            _state.update {
                it.copy(cloud = cloudView(), syncBusy = false,
                    cloudMessage = if (quiet && !e.unauthorized) it.cloudMessage else e.text)
            }
        }
    }

    /**
     * Rozpoczęte filmy i odcinki z Twojego Plex/Jellyfin (Resume / On Deck) – do „Oglądaj dalej”.
     * Najwyżej co 3 minuty; serwer, który nie odpowiada (np. poza domem), zostawia poprzednie pozycje.
     */
    private fun refreshLibraryContinue(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - libContAt < (if (metered()) 15 else 3) * 60_000) return
        libContAt = now
        viewModelScope.launch {
            val servers = withContext(Dispatchers.IO) { cloud.libraryServers(vault.load()) }
            val got = if (servers.isEmpty()) emptyMap() else mediaLibrary.resume(servers)
            if (servers.isNotEmpty()) libServers = servers
            val ids = servers.map { it.id }.toSet()
            libCont = libCont.filter { it.item.serviceId in ids && it.item.serviceId !in got } + got.values.flatten()
            if (cloud.data.loggedIn) _state.update { it.copy(cont = cloud.continueList(libCont.map { c -> c.item })) }
        }
    }

    private suspend fun afterLogin() {
        prefs.setSync(null) // połączenie bezpośrednio z komputerem zastępuje serwer
        prefs.setSyncHintDone()
        pcSites.clear() // z serwerem strony komputera przychodzą jego rekordami
        contFile.delete()
        _state.update { it.copy(link = null, cloud = cloudView()) }
        cloudSync(quiet = true)
        moveLocalSites()
        val d = cloud.data
        _state.update { it.copy(syncBusy = false, cloudMessage = tr("Connected to the server {server} as {name}. Settings downloaded.", "server" to (d.serverName ?: ""), "name" to d.userName)) }
    }

    /** Logowanie hasłem (telefon; na TV jako wyjście awaryjne). */
    fun cloudLogin(address: String, username: String, password: String) {
        if (username.isBlank() || password.isEmpty()) {
            _state.update { it.copy(cloudMessage = tr("Enter the account name and password.")) }
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(syncBusy = true, cloudMessage = tr("Connecting to the server…")) }
            try {
                cloud.login(address, username, password, deviceName(), kind)
                storeWebKey(password) // TV: logowania stron; TV i telefon: biblioteka Plex/Jellyfin
                afterLogin()
            } catch (e: CloudException) {
                _state.update { it.copy(syncBusy = false, cloudMessage = e.text) }
            }
        }
    }

    /** Łączenie kodem: TV pokazuje kod i QR, użytkownik zatwierdza na telefonie, komputerze albo w panelu. */
    fun cloudLinkStart(address: String) {
        linkJob?.cancel()
        linkJob = viewModelScope.launch {
            _state.update { it.copy(syncBusy = true, cloudMessage = tr("Connecting to the server…")) }
            val started: Triple<app.watchmevod.core.data.LinkStart, ServerInfo, String>
            // Jednorazowa para kluczy: zatwierdzający może pod nią przekazać klucz konta (logowania z komputera).
            val pair = app.watchmevod.core.data.LinkKey.keyPair()
            try {
                started = cloud.linkStart(address, deviceName(), kind, pair.pub)
            } catch (e: CloudException) {
                _state.update { it.copy(syncBusy = false, cloudMessage = e.text) }
                return@launch
            }
            val (l, info, url) = started
            val expires = System.currentTimeMillis() + l.expiresIn * 1000L
            _state.update {
                it.copy(syncBusy = false, cloudMessage = null, link = LinkView(l.userCode, "$url/link?code=${l.userCode}", expires))
            }
            while (System.currentTimeMillis() < expires) {
                delay(l.interval.coerceAtLeast(2) * 1000L)
                try {
                    val r = cloud.linkPoll(info, url, address, l.pollId)
                    if (r != null) {
                        val dek = withContext(Dispatchers.Default) { app.watchmevod.core.data.LinkKey.open(pair.priv, r.key, l.userCode) }
                        if (dek != null) runCatching { vault.save(dek) }.onFailure { vault.clear() } else vault.clear() // bez koperty: logowania tylko po haśle
                        afterLogin()
                        return@launch
                    }
                } catch (e: CloudException) {
                    if (e.code != "network") {
                        _state.update { it.copy(link = null, cloudMessage = e.text) }
                        return@launch
                    }
                }
            }
            _state.update { it.copy(link = null, cloudMessage = tr("The code has expired. Generate a new one.")) }
        }
    }

    fun cloudLinkCancel() {
        linkJob?.cancel()
        _state.update { it.copy(link = null, syncBusy = false) }
    }

    /** Zatwierdzenie kodu z telewizora na tym urządzeniu (telefon zalogowany do serwera). */
    fun cloudApprove(code: String) = viewModelScope.launch {
        try {
            val c = cloud.linkCheck(code)
            val dek = if (c.pub != null) vault.load() else null
            val key = if (dek != null) withContext(Dispatchers.Default) {
                runCatching { app.watchmevod.core.data.LinkKey.seal(dek, c.pub!!, c.userCode.ifEmpty { code }) }.getOrNull()
            } else null
            cloud.linkApprove(code, key)
            val msg = when {
                key != null -> tr("Device connected with your sign-ins: {device}.", "device" to c.deviceName)
                c.pub != null -> tr("Device connected: {device}. To pass it your sign-ins (Plex / Jellyfin, your sites), sign in on this phone with your password and connect it again.", "device" to c.deviceName)
                else -> tr("Device connected: {device}.", "device" to c.deviceName)
            }
            _state.update { it.copy(cloudMessage = msg) }
        } catch (e: CloudException) {
            _state.update { it.copy(cloudMessage = e.text) }
        }
    }

    fun cloudSetUrls(text: String) {
        try {
            cloud.setUrls(text)
            _state.update { it.copy(cloud = cloudView(), cloudMessage = tr("Addresses saved.")) }
            viewModelScope.launch { syncNow(quiet = true) }
        } catch (e: CloudException) {
            _state.update { it.copy(cloudMessage = e.text) }
        }
    }

    fun cloudLogout() = viewModelScope.launch {
        libJob?.cancel()
        plexJob?.cancel()
        linkJob?.cancel()
        updateJob?.cancel()
        cloud.logout()
        vault.clear()
        libCont = emptyList()
        libServers = emptyList()
        libContAt = 0L
        updateInfo = null
        runCatching {
            android.webkit.WebStorage.getInstance().deleteAllData()
            android.webkit.CookieManager.getInstance().removeAllCookies(null)
            android.webkit.CookieManager.getInstance().flush()
        }
        _state.update {
            it.copy(
                cloud = null,
                cont = emptyList(),
                users = UsersView(),
                search = it.search.copy(library = emptyList(), libraryErrors = emptyList(), libraryAvailable = false, libraryLoading = false),
                services = allServices(),
                cloudMessage = tr("Signed out of the server. The settings stay on this device."),
            )
        }
    }

    /** Adresy, z którymi łączy się synchronizacja (serwer, komputer, Plex/Jellyfin) – do zgody na sieć lokalną. */
    fun localNetworkUrls(): List<String> =
        cloud.data.urls +
            listOfNotNull(_state.value.settings?.sync?.let { "http://${it.host}:${it.port}" }) +
            listOf("jellyfin", "plex").flatMap { id ->
                val (l, r) = cloud.libraryUrls(id)
                listOf(l, r).filter { it.isNotEmpty() }
            }

    fun localNetworkDenied() {
        val text = tr("Without the “Nearby devices” permission (local network) this device can’t connect to an address on your home network – only the domain address is left. You can turn the permission on in system settings: Apps → WatchMeVod → Permissions.")
        _state.update { it.copy(cloudMessage = text, syncMessage = text) }
    }

    // ---------- aktualizacje z serwera ----------

    private var updateJob: Job? = null
    private var updateFile: java.io.File? = null

    private fun updateSet(f: (UpdateView) -> UpdateView) = _state.update { it.copy(update = f(it.update)) }

    private fun currentVersion(): String = runCatching {
        val ctx = getApplication<Application>()
        ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName
    }.getOrNull()?.substringBefore('-').orEmpty()

    private var updateInfo: UpdateInfo? = null

    /**
     * „Sprawdź aktualizację”: tylko pyta serwer o najnowszą wersję tej aplikacji i mówi, czy jest nowsza.
     * Niczego nie pobiera – to robi dopiero „Pobierz i zainstaluj” ([updateInstall]).
     */
    fun updateCheck() {
        if (!cloud.data.loggedIn) {
            updateSet { it.copy(message = tr("Updates come from your sync server – connect to it first.")) }
            return
        }
        updateJob?.cancel()
        updateJob = viewModelScope.launch {
            val current = currentVersion()
            updateSet { it.copy(current = current, busy = true, progress = null, available = false, message = tr("Checking…")) }
            try {
                val info = cloud.updateInfo(kind)
                val latest = info.version
                updateInfo = info.takeIf { latest != null && AppVersions.compare(current, latest) < 0 }
                when {
                    latest == null -> updateSet { it.copy(busy = false, latest = null, message = tr("The server has no version of this app yet.")) }
                    AppVersions.compare(current, latest) >= 0 ->
                        updateSet { it.copy(busy = false, latest = latest, message = tr("You have the latest version ({version}).", "version" to current)) }
                    else -> updateSet {
                        it.copy(busy = false, latest = latest, available = true,
                            message = tr("Version {version} is available (you have {current}).", "version" to latest, "current" to current))
                    }
                }
            } catch (e: CloudException) {
                updateSet { it.copy(busy = false, progress = null, message = e.text) }
            }
        }
    }

    /**
     * „Pobierz i zainstaluj”: pobiera sprawdzoną wcześniej nowszą wersję (jeśli jeszcze jej nie ma), sprawdza
     * sumę SHA-256 i uruchamia instalację (system pyta o potwierdzenie). Bez zgody na instalowanie aplikacji
     * najpierw otwiera ekran tej zgody – plik zostaje, więc ponowne kliknięcie od razu instaluje.
     */
    fun updateInstall() {
        val info = updateInfo ?: return updateCheck()
        val latest = info.version?.takeIf { Regex("""^\d{1,4}\.\d{1,4}\.\d{1,4}$""").matches(it) } ?: return updateCheck()
        if (_state.value.update.busy) return
        updateJob?.cancel()
        updateJob = viewModelScope.launch {
            val ctx = getApplication<Application>()
            val file = java.io.File(java.io.File(ctx.cacheDir, "updates"), "WatchMeVod-$latest.apk")
            if (updateFile != file || !file.exists()) {
                updateSet { it.copy(busy = true, progress = 0f, message = tr("Downloading version {version}…", "version" to latest)) }
                try {
                    if (!download(info, latest, file)) return@launch
                } catch (e: CloudException) {
                    updateSet { it.copy(busy = false, progress = null, message = e.text) }
                    return@launch
                }
            }
            install(file)
        }
    }

    /** Pobiera plik i sprawdza sumę; false (z komunikatem), gdy plik jest uszkodzony. */
    private suspend fun download(info: UpdateInfo, latest: String, file: java.io.File): Boolean {
        file.parentFile?.apply { mkdirs(); listFiles()?.forEach { it.delete() } } // stare pobrania
        updateFile = null
        cloud.downloadUpdate(kind, latest, file) { got ->
            val p = if (info.size > 0) (got.toFloat() / info.size).coerceIn(0f, 1f) else 0f
            if (p - (_state.value.update.progress ?: 0f) >= 0.02f || p >= 1f) updateSet { it.copy(progress = p) }
        }
        val ok = withContext(Dispatchers.IO) { info.sha256.isNotEmpty() && AppVersions.sha256(file).equals(info.sha256, ignoreCase = true) }
        if (!ok) {
            file.delete()
            updateSet { it.copy(busy = false, progress = null, message = tr("The downloaded file is damaged (checksum mismatch). Try again.")) }
            return false
        }
        updateFile = file
        updateSet { it.copy(busy = false, progress = null) }
        return true
    }

    private suspend fun install(file: java.io.File) {
        val ctx = getApplication<Application>()
        if (!ApkInstaller.canInstall(ctx)) {
            val opened = ApkInstaller.openPermission(ctx)
            updateSet {
                it.copy(message = if (opened) tr("Allow WatchMeVod to install apps (one time), come back and press “Download and install” again.")
                else tr("Allow installing apps from WatchMeVod in the system settings, then press “Download and install” again."))
            }
            return
        }
        try {
            withContext(Dispatchers.IO) { ApkInstaller.install(ctx, file) }
            updateSet { it.copy(message = tr("Confirm the update in the system window. WatchMeVod then closes – open it again and you have the new version.")) }
        } catch (e: Exception) {
            updateSet { it.copy(message = tr("The installation failed: {error}", "error" to (e.message ?: e.javaClass.simpleName))) }
        }
    }

    // ---------- konta domowników (administrator) ----------

    private fun usersUpdate(f: (UsersView) -> UsersView) = _state.update { it.copy(users = f(it.users)) }

    /** Wykonuje operację na kontach i odświeża listę; [done] = komunikat po sukcesie. */
    private fun usersRun(done: String?, added: Boolean = false, op: suspend () -> Unit) = viewModelScope.launch {
        usersUpdate { it.copy(busy = true, message = null) }
        try {
            op()
            val list = cloud.users()
            usersUpdate { it.copy(list = list, loaded = true, busy = false, message = done, added = it.added + if (added) 1 else 0) }
        } catch (e: CloudException) {
            if (e.code == "forbidden") runCatching { cloud.refreshMe() }
            usersUpdate { it.copy(busy = false, message = e.text) }
            _state.update { it.copy(cloud = cloudView()) }
        }
    }

    fun usersLoad() = usersRun(null) {}

    fun userAdd(name: String, password: String, admin: Boolean) {
        if (name.isBlank() || password.length < 8) {
            usersUpdate { it.copy(message = tr("Enter a name and a password of at least 8 characters.")) }
            return
        }
        usersRun(tr("Account added: {name}. Sign in with it on the other person’s phone, TV or computer.", "name" to name.trim()), added = true) {
            cloud.addUser(name, password, admin)
        }
    }

    fun userPassword(id: String, password: String) {
        if (password.length < 8) {
            usersUpdate { it.copy(message = tr("The password needs at least 8 characters.")) }
            return
        }
        usersRun(tr("Password changed.")) { cloud.setUserPassword(id, password) }
    }

    fun userDelete(id: String) = usersRun(tr("Account deleted.")) { cloud.deleteUser(id) }

    fun cloudActions() = CloudActions(
        login = ::cloudLogin,
        linkStart = ::cloudLinkStart,
        linkCancel = ::cloudLinkCancel,
        approve = { cloudApprove(it) },
        setUrls = ::cloudSetUrls,
        logout = { cloudLogout() },
        libraryConnect = ::libraryConnect,
        libraryForget = ::libraryForget,
        plexConnect = ::plexConnect,
        plexCancel = ::plexCancel,
        savedUrls = cloud.data.urls,
        usersLoad = { usersLoad() },
        userAdd = ::userAdd,
        userPassword = ::userPassword,
        userDelete = { userDelete(it) },
    )
}
