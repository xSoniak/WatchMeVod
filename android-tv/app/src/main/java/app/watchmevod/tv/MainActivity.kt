// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.watchmevod.core.AppState
import app.watchmevod.core.I18n
import app.watchmevod.core.LocalNetworkGate
import app.watchmevod.core.Screen
import app.watchmevod.tv.ui.MessageBar
import app.watchmevod.tv.ui.SearchScreen
import app.watchmevod.tv.ui.SettingsScreen
import app.watchmevod.tv.ui.StartScreen
import app.watchmevod.tv.ui.TonightActions
import app.watchmevod.tv.ui.TonightScreen
import app.watchmevod.tv.ui.TvEpisodesDialog
import app.watchmevod.tv.ui.Wmv
import app.watchmevod.tv.ui.WmvTheme

class MainActivity : ComponentActivity() {
    private val app: AppState by viewModels()
    private val lan = LocalNetworkGate(this) { app }

    override fun onCreate(savedInstanceState: Bundle?) {
        I18n.init(this) // język interfejsu (Ustawienia → Język aplikacji), przed pierwszym tekstem
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) lan.checkOnStart()
        val ctx = applicationContext // ViewModel żyje dłużej niż Activity – bez odwołania do niej
        app.webOpener = { _, name, url -> BrowserActivity.open(ctx, name, url) }
        app.libraryOpener = { name, url, storage -> BrowserActivity.open(ctx, name, url, storage) }
        setContent {
            WmvTheme {
                val state by app.state.collectAsStateWithLifecycle()
                Box(Modifier.fillMaxSize().background(Wmv.background)) {
                    BackHandler(enabled = state.screen != Screen.START) { app.show(Screen.START) }
                    when (state.screen) {
                        Screen.START -> StartScreen(
                            state,
                            onSearch = { app.show(Screen.SEARCH) },
                            onNav = app::show,
                            onOpen = app::openService,
                            onContinue = app::openContinue,
                        )
                        Screen.TONIGHT -> TonightScreen(
                            state,
                            TonightActions(
                                mode = app::tonightMode, filter = app::tonightFilter, draw = app::tonightDraw,
                                query = app::tonightQuery, suggest = app::tonightSuggest, pick = app::tonightPick,
                                pair = app::tonightPair, index = app::tonightIndex, open = app::openTonight,
                                pairKey = app::pairKey, episodes = app::openEpisodes,
                            ),
                            onNav = app::show,
                        )
                        Screen.SEARCH -> SearchScreen(
                            state,
                            view = app.searchView(state),
                            libraryNote = app.libraryNote(state),
                            onQuery = app::setQuery,
                            onSearch = app::search,
                            onOnlyMine = app::setOnlyMine,
                            onWithLibrary = app::setWithLibrary,
                            onOpen = app::openProvider,
                            onOpenLib = app::openLibrary,
                            onEpisodes = app::openEpisodes,
                            onNav = app::show,
                        )
                        Screen.SETTINGS -> SettingsScreen(
                            state,
                            onToggle = app::toggleMine,
                            onRegion = { app.setRegion(it) },
                            onLanguage = { app.setLanguage(it) },
                            onPerService = { app.setContinuePerService(it) },
                            onPair = lan::pair,
                            onSyncNow = { lan.syncNow() },
                            onUnpair = { app.unpair() },
                            cloud = lan.wrap(app.cloudActions()),
                            onNav = app::show,
                            onUpdateCheck = { lan.runLocal { app.updateCheck() } },
                            onUpdateInstall = { lan.runLocal { app.updateInstall() } },
                            onSaveSite = app::saveSite,
                            onRemoveSite = app::removeSite,
                        )
                    }
                    MessageBar(state.message)
                    state.episodes?.let { TvEpisodesDialog(it, onDismiss = app::closeEpisodes) }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        app.onResume()
    }

    override fun onPause() {
        app.onPause()
        super.onPause()
    }
}
