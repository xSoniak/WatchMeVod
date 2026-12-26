// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.watchmevod.core.AppState
import app.watchmevod.core.I18n
import app.watchmevod.phone.ui.EpisodesDialog
import app.watchmevod.core.LocalNetworkGate
import app.watchmevod.core.Screen
import app.watchmevod.phone.ui.MessageBar
import app.watchmevod.phone.ui.NavPill
import app.watchmevod.phone.ui.SearchScreen
import app.watchmevod.phone.ui.SettingsScreen
import app.watchmevod.phone.ui.StartScreen
import app.watchmevod.phone.ui.TonightActions
import app.watchmevod.phone.ui.TonightScreen
import app.watchmevod.phone.ui.Wmv
import app.watchmevod.phone.ui.WmvTheme

class MainActivity : ComponentActivity() {
    private val app: AppState by viewModels()
    private val lan = LocalNetworkGate(this) { app }

    override fun onCreate(savedInstanceState: Bundle?) {
        I18n.init(this) // język interfejsu (Ustawienia → Język aplikacji), przed pierwszym tekstem
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        val ctx = applicationContext
        app.libraryOpener = { _, url, storage -> WebActivity.open(ctx, url, storage) }
        if (savedInstanceState == null) {
            handleShare(intent)
            lan.checkOnStart()
        }
        setContent {
            WmvTheme {
                val state by app.state.collectAsStateWithLifecycle()
                val bars = WindowInsets.safeDrawing.asPaddingValues()
                val dir = LocalLayoutDirection.current
                // Treść pod paskiem stanu, nad pastylką nawigacji; ograniczona szerokość na tabletach.
                val padding = PaddingValues(
                    start = bars.calculateStartPadding(dir) + 16.dp,
                    end = bars.calculateEndPadding(dir) + 16.dp,
                    top = bars.calculateTopPadding() + 8.dp,
                    bottom = bars.calculateBottomPadding() + 96.dp,
                )
                Box(Modifier.fillMaxSize().background(Wmv.background)) {
                    BackHandler(enabled = state.screen != Screen.START) { app.show(Screen.START) }
                    Box(Modifier.fillMaxSize().widthIn(max = 900.dp).align(Alignment.TopCenter)) {
                        when (state.screen) {
                            Screen.START -> StartScreen(
                                state, padding,
                                onSearch = { app.show(Screen.SEARCH) },
                                onSettings = { app.show(Screen.SETTINGS) },
                                onCloseSyncHint = { app.closeSyncHint() },
                                onOpen = app::openService,
                                onContinue = app::openContinue,
                                sitesShared = state.cloud != null,
                                onSaveSite = app::saveSite,
                                onRemoveSite = app::removeSite,
                            )
                            Screen.TONIGHT -> TonightScreen(
                                state, padding,
                                TonightActions(
                                    mode = app::tonightMode, filter = app::tonightFilter, draw = app::tonightDraw,
                                    query = app::tonightQuery, suggest = app::tonightSuggest, pick = app::tonightPick,
                                    pair = app::tonightPair, index = app::tonightIndex, open = app::openTonight,
                                    pairKey = app::pairKey, episodes = app::openEpisodes,
                                ),
                            )
                            Screen.SEARCH -> SearchScreen(
                                state, app.searchView(state), app.libraryNote(state), padding,
                                onQuery = app::setQuery,
                                onSearch = app::search,
                                onOnlyMine = app::setOnlyMine,
                                onWithLibrary = app::setWithLibrary,
                                onOpen = app::openProvider,
                                onOpenLib = app::openLibrary,
                                onEpisodes = app::openEpisodes,
                            )
                            Screen.SETTINGS -> SettingsScreen(
                                state, padding,
                                onToggle = app::toggleMine,
                                onRegion = { app.setRegion(it) },
                                onLanguage = { app.setLanguage(it) },
                                onPerService = { app.setContinuePerService(it) },
                                onPair = lan::pair,
                                onSyncNow = { lan.syncNow() },
                                onUnpair = { app.unpair() },
                                cloud = lan.wrap(app.cloudActions()),
                                sitesShared = state.cloud != null,
                                onSaveSite = app::saveSite,
                                onRemoveSite = app::removeSite,
                                onTonightCount = { app.setTonightCount(it) },
                                onUpdateCheck = { lan.runLocal { app.updateCheck() } },
                                onUpdateInstall = { lan.runLocal { app.updateInstall() } },
                            )
                        }
                    }
                    // Zasłona pod paskiem stanu: przewijana treść nie wchodzi pod zegar.
                    Box(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).background(Wmv.navy2))
                    Column(
                        Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 14.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        MessageBar(state.message, Modifier.padding(horizontal = 16.dp, vertical = 10.dp))
                        NavPill(state.screen, app::show)
                    }
                    state.episodes?.let { EpisodesDialog(it, onDismiss = app::closeEpisodes) }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleShare(intent)
    }

    /** „Udostępnij” z aplikacji serwisu albo przeglądarki: od razu wyszukiwarka z tytułem. */
    private fun handleShare(intent: Intent?) {
        if (intent?.action != Intent.ACTION_SEND) return
        app.searchShared(intent.getStringExtra(Intent.EXTRA_TEXT) ?: intent.getStringExtra(Intent.EXTRA_SUBJECT))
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
