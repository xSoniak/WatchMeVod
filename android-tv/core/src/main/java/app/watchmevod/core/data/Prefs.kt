// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.core.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/** Połączenie z komputerem (synchronizacja ustawień, shared/sync-protocol.md). */
data class SyncLink(val host: String, val port: Int, val token: String, val pcName: String)

data class TvSettings(
    /** null = jeszcze nie wybrano: „moje platformy” to wtedy zainstalowane aplikacje serwisów. */
    val myPlatforms: Set<String>?,
    val region: String,
    val language: String,
    val updatedAt: Long,
    val sync: SyncLink?,
    /** „Oglądaj dalej”: najwyżej tyle pozycji z jednego serwisu (1–5), wspólne z komputerem. */
    val continuePerService: Int = 3,
    /** Wyszukiwarka sprawdza też Plex/Jellyfin (tylko to urządzenie). */
    val searchLibrary: Boolean = true,
    /** „Na wieczór”: ile kart w talii (3/5/10/15, tylko to urządzenie). */
    val tonightCount: Int = Tonight.DEFAULT_COUNT,
    /** Podpowiedź o synchronizacji na ekranie startowym: zamknięta „X” albo urządzenie już raz połączone. */
    val syncHintDone: Boolean = false,
)

private val Context.store by preferencesDataStore("settings")

class Prefs(private val context: Context) {
    private object K {
        val mine = stringSetPreferencesKey("myPlatforms")
        val region = stringPreferencesKey("region")
        val language = stringPreferencesKey("language")
        val updatedAt = longPreferencesKey("updatedAt")
        val host = stringPreferencesKey("syncHost")
        val port = intPreferencesKey("syncPort")
        val token = stringPreferencesKey("syncToken")
        val pcName = stringPreferencesKey("syncPcName")
        val perService = intPreferencesKey("continuePerService")
        val searchLibrary = androidx.datastore.preferences.core.booleanPreferencesKey("searchLibrary")
        val tonightCount = intPreferencesKey("tonightCount")
        val syncHintDone = androidx.datastore.preferences.core.booleanPreferencesKey("syncHintDone")
    }

    suspend fun setSyncHintDone() {
        context.store.edit { it[K.syncHintDone] = true }
    }

    suspend fun setTonightCount(n: Int) {
        context.store.edit { it[K.tonightCount] = n }
    }

    suspend fun setSearchLibrary(on: Boolean) {
        context.store.edit { it[K.searchLibrary] = on }
    }

    val flow: Flow<TvSettings> = context.store.data.map(::read)

    suspend fun get(): TvSettings = flow.first()

    private fun read(p: Preferences): TvSettings {
        val token = p[K.token]
        val host = p[K.host]
        return TvSettings(
            myPlatforms = p[K.mine],
            region = p[K.region] ?: "PL",
            language = p[K.language] ?: "pl-PL",
            updatedAt = p[K.updatedAt] ?: 0L,
            sync = if (token != null && host != null) SyncLink(host, p[K.port] ?: 47800, token, p[K.pcName].orEmpty()) else null,
            continuePerService = (p[K.perService] ?: 3).coerceIn(1, 5),
            searchLibrary = p[K.searchLibrary] ?: true,
            tonightCount = p[K.tonightCount]?.takeIf { it in Tonight.COUNTS } ?: Tonight.DEFAULT_COUNT,
            syncHintDone = p[K.syncHintDone] ?: false,
        )
    }

    /** Zmiana przez użytkownika na tym urządzeniu: nowy znacznik czasu, żeby wygrała przy synchronizacji. */
    suspend fun update(myPlatforms: Set<String>? = null, region: String? = null, language: String? = null, continuePerService: Int? = null) {
        context.store.edit { p ->
            continuePerService?.let { p[K.perService] = it.coerceIn(1, 5) }
            myPlatforms?.let { p[K.mine] = it }
            region?.let { p[K.region] = it }
            language?.let { p[K.language] = it }
            p[K.updatedAt] = System.currentTimeMillis()
        }
    }

    /** Stan z komputera (z jego znacznikiem czasu). */
    suspend fun applyRemote(state: SyncState) {
        context.store.edit { p ->
            p[K.mine] = state.myPlatforms.toSet()
            p[K.region] = state.region
            p[K.language] = state.language
            p[K.perService] = state.continuePerService.coerceIn(1, 5)
            p[K.updatedAt] = state.updatedAt
        }
    }

    /** Ustawienia z serwera synchronizacji (protokół 2) – z czasem zmiany z serwera, nie z tego urządzenia. */
    suspend fun applyCloud(r: RemoteSettings) {
        if (r.isEmpty) return
        context.store.edit { p ->
            r.myPlatforms?.let { p[K.mine] = it.toSet() }
            r.region?.let { p[K.region] = it }
            r.language?.let { p[K.language] = it }
            r.continuePerService?.let { p[K.perService] = it.coerceIn(1, 5) }
            if (r.updatedAt > (p[K.updatedAt] ?: 0L)) p[K.updatedAt] = r.updatedAt
        }
    }

    suspend fun setSync(link: SyncLink?) {
        context.store.edit { p ->
            if (link == null) {
                p.remove(K.host); p.remove(K.port); p.remove(K.token); p.remove(K.pcName)
            } else {
                p[K.syncHintDone] = true
                p[K.host] = link.host; p[K.port] = link.port; p[K.token] = link.token; p[K.pcName] = link.pcName
            }
        }
    }
}
