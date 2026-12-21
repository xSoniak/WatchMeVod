// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core

import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import app.watchmevod.core.data.CloudRecords
import app.watchmevod.core.data.LibraryMatch

/**
 * Android 17+ (targetSdk 37): połączenie z adresem w sieci domowej (serwer na NAS-ie, komputer)
 * wymaga zgody ACCESS_LOCAL_NETWORK (grupa „Urządzenia w pobliżu”). Bez niej połączenie
 * kończy się błędem sieci, a adres z domeną działa dalej. Prosimy o zgodę dopiero wtedy,
 * gdy akcja naprawdę łączy się z adresem lokalnym. Utworzyć jako pole aktywności (przed onStart).
 */
class LocalNetworkGate(private val activity: ComponentActivity, private val app: () -> AppState) {
    private var pending: (() -> Unit)? = null
    private var pendingHasRemote = false

    private val launcher = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val run = pending
        pending = null
        if (ok) {
            run?.invoke()
        } else {
            app().localNetworkDenied()
            if (pendingHasRemote) run?.invoke()
        }
    }

    fun granted(): Boolean =
        Build.VERSION.SDK_INT < 37 || ContextCompat.checkSelfPermission(activity, PERMISSION) == PackageManager.PERMISSION_GRANTED

    /** Wykonuje akcję; gdy wśród adresów jest lokalny, a zgody brak – najpierw o nią prosi. */
    fun run(urls: List<String>, action: () -> Unit) {
        if (granted() || urls.none(CloudRecords::isLocal)) return action()
        pending = action
        pendingHasRemote = urls.any { !CloudRecords.isLocal(it) }
        launcher.launch(PERMISSION)
    }

    fun wrap(c: CloudActions): CloudActions = c.copy(
        login = { a, u, p -> run(CloudRecords.parseUrls(a)) { c.login(a, u, p) } },
        linkStart = { a -> run(CloudRecords.parseUrls(a)) { c.linkStart(a) } },
        approve = { code -> run(app().localNetworkUrls()) { c.approve(code) } },
        setUrls = { t -> run(CloudRecords.parseUrls(t)) { c.setUrls(t) } },
        libraryConnect = { l, r, u, p, ap ->
            val urls = listOf(l, r).mapNotNull { LibraryMatch.normalizeServer(it) } + app().localNetworkUrls()
            run(urls) { c.libraryConnect(l, r, u, p, ap) }
        },
        usersLoad = { run(app().localNetworkUrls()) { c.usersLoad() } },
        userAdd = { n, p, a -> run(app().localNetworkUrls()) { c.userAdd(n, p, a) } },
        userPassword = { id, p -> run(app().localNetworkUrls()) { c.userPassword(id, p) } },
        userDelete = { id -> run(app().localNetworkUrls()) { c.userDelete(id) } },
    )

    fun runLocal(action: () -> Unit) = run(app().localNetworkUrls(), action)

    fun pair(address: String, code: String) = run(listOf("http://" + address.trim())) { app().pair(address, code) }

    fun syncNow() = run(app().localNetworkUrls()) { app().syncNowAsync() }

    /** Po uruchomieniu: urządzenie już połączone z adresem lokalnym (np. po aktualizacji), a zgody brak. */
    fun checkOnStart() {
        val urls = app().localNetworkUrls()
        if (!granted() && urls.any(CloudRecords::isLocal)) run(urls) { app().syncNowAsync() }
    }

    companion object {
        const val PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK"
    }
}
