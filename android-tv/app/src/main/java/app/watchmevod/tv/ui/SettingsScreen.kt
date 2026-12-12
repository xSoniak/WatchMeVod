// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.runtime.remember
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Icon
import androidx.tv.material3.Text
import app.watchmevod.tv.BuildConfig
import app.watchmevod.tv.Screen
import app.watchmevod.tv.UiState

val PER_SERVICE = listOf(1 to "1 pozycja", 2 to "2 pozycje", 3 to "3 pozycje", 4 to "4 pozycje", 5 to "5 pozycji")

val REGIONS = listOf(
    "PL" to "Polska", "CZ" to "Czechy", "SK" to "Słowacja", "DE" to "Niemcy", "AT" to "Austria",
    "GB" to "Wielka Brytania", "IE" to "Irlandia", "NL" to "Holandia", "FR" to "Francja", "ES" to "Hiszpania",
    "IT" to "Włochy", "SE" to "Szwecja", "NO" to "Norwegia", "DK" to "Dania", "US" to "Stany Zjednoczone", "CA" to "Kanada",
)
val LANGUAGES = listOf("pl-PL" to "Polski", "en-US" to "English", "de-DE" to "Deutsch")

@Composable
fun SettingsScreen(
    state: UiState,
    onToggle: (String) -> Unit,
    onRegion: (String) -> Unit,
    onLanguage: (String) -> Unit,
    onPerService: (Int) -> Unit,
    onPair: (String, String) -> Unit,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit,
    onNav: (Screen) -> Unit,
) {
    val settings = state.settings
    var dialog by rememberSaveable { mutableStateOf<String?>(null) }
    var address by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    val first = remember { FocusRequester() }
    val syncBtn = remember { FocusRequester() }
    val linkedOnEntry = remember { settings?.sync != null }
    LaunchedEffect(state.services.isNotEmpty()) { runCatching { first.requestFocus() } }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 48.dp, end = 48.dp, top = 24.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            TopBar(Screen.SETTINGS, onNav)
        }
        item {
            Card {
                SectionTitle("Moje platformy")
                Text(
                    "Zaznacz serwisy, które masz. Trafiają na górę ekranu startowego i do filtra wyszukiwarki." +
                        if (settings?.myPlatforms == null) " Na razie to zainstalowane aplikacje serwisów." else "",
                    fontSize = 14.sp, color = Wmv.muted,
                )
                Spacer(Modifier.height(12.dp))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for ((i, s) in state.services.withIndex()) {
                        val on = s.id in state.mine
                        val note = if (s.id in state.installed) "" else "  · brak aplikacji"
                        Pill((if (on) "✓  " else "") + s.name + note, { onToggle(s.id) },
                            if (i == 0) Modifier.focusRequester(first) else Modifier, active = on)
                    }
                }
            }
        }
        item {
            Card {
                SectionTitle("Region i język")
                Text("Region decyduje, które oferty pokazuje wyszukiwarka.", fontSize = 14.sp, color = Wmv.muted)
                Spacer(Modifier.height(12.dp))
                Row {
                    Pill("Region: " + (REGIONS.firstOrNull { it.first == settings?.region }?.second ?: settings?.region.orEmpty()), { dialog = "region" })
                    Spacer(Modifier.width(12.dp))
                    Pill("Język: " + (LANGUAGES.firstOrNull { it.first == settings?.language }?.second ?: settings?.language.orEmpty()), { dialog = "language" })
                }
            }
        }
        item {
            Card {
                SectionTitle("Oglądaj dalej")
                Text(
                    "Rząd na ekranie Start z tym, co zaczęte – lista przychodzi z komputera. Tu ustawiasz, ile pozycji " +
                        "pokazać z jednego serwisu (wspólne z komputerem). Które serwisy trafiają na listę, wybierasz na komputerze.",
                    fontSize = 14.sp, color = Wmv.muted,
                )
                Spacer(Modifier.height(12.dp))
                Pill("Z jednego serwisu: najwyżej ${settings?.continuePerService ?: 3}", { dialog = "perService" })
            }
        }
        item {
            Card {
                SectionTitle("Połączenie z komputerem")
                val link = settings?.sync
                if (link != null) {
                    Text("Połączono z komputerem ${link.pcName} (${link.host}:${link.port}). Moje platformy, region, język i limit „Oglądaj dalej” są wspólne.",
                        fontSize = 14.sp, color = Wmv.text)
                    Spacer(Modifier.height(12.dp))
                    Row {
                        Pill(if (state.syncBusy) "Synchronizuję…" else "Synchronizuj teraz", onSyncNow, Modifier.focusRequester(syncBtn), active = true)
                        // Przycisk „Połącz” znika po sparowaniu – fokus przechodzi tutaj, a nie na przypadkowy element.
                        LaunchedEffect(link.host) { if (!linkedOnEntry) runCatching { syncBtn.requestFocus() } }
                        Spacer(Modifier.width(12.dp))
                        Pill("Rozłącz", onUnpair)
                    }
                } else {
                    Text(
                        "Na komputerze otwórz WatchMeVod → Ustawienia → Synchronizacja z TV, włącz ją i odczytaj adres oraz 6-cyfrowy kod.",
                        fontSize = 14.sp, color = Wmv.muted,
                    )
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Field(address, { address = it }, "Adres komputera, np. 192.168.1.20", 360, KeyboardType.Uri)
                        Spacer(Modifier.width(12.dp))
                        Field(code, { code = it.filter(Char::isDigit).take(6) }, "Kod (6 cyfr)", 180, KeyboardType.NumberPassword)
                        Spacer(Modifier.width(12.dp))
                        Pill(if (state.syncBusy) "Łączę…" else "Połącz", { onPair(address, code) }, active = true)
                    }
                }
                state.syncMessage?.let {
                    Spacer(Modifier.height(12.dp))
                    Text(it, fontSize = 14.sp, color = Wmv.cyan)
                }
            }
        }
        item {
            Card {
                SectionTitle("O programie")
                Text(
                    "WatchMeVod ${BuildConfig.VERSION_NAME} – wolne oprogramowanie (GPL-3.0). Kafelki uruchamiają aplikacje serwisów " +
                        "zainstalowane na telewizorze; WatchMeVod niczego nie odtwarza sam i nie obchodzi zabezpieczeń. " +
                        "Dane o filmach: JustWatch.",
                    fontSize = 14.sp, color = Wmv.muted,
                )
            }
        }
    }

    when (dialog) {
        "region" -> OptionDialog("Region", REGIONS, settings?.region ?: "PL", onRegion) { dialog = null }
        "language" -> OptionDialog("Język opisów", LANGUAGES, settings?.language ?: "pl-PL", onLanguage) { dialog = null }
        "perService" -> OptionDialog(
            "Oglądaj dalej: z jednego serwisu", PER_SERVICE, settings?.continuePerService ?: 3, onPerService,
        ) { dialog = null }
    }
}

@Composable
private fun Card(content: @Composable () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(Wmv.navy2.copy(alpha = .7f), RoundedCornerShape(18.dp))
            .padding(20.dp),
    ) { content() }
}

@Composable
private fun Field(value: String, onChange: (String) -> Unit, hint: String, widthDp: Int, type: KeyboardType) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = Modifier.width(widthDp.dp).tvTextField(),
        singleLine = true,
        textStyle = TextStyle(fontSize = 16.sp, color = Wmv.text, fontWeight = FontWeight.Medium),
        placeholder = { androidx.compose.material3.Text(hint, fontSize = 15.sp, color = Wmv.muted) },
        shape = RoundedCornerShape(16.dp),
        keyboardOptions = KeyboardOptions(keyboardType = type),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3,
            focusedContainerColor = Wmv.navy3.copy(alpha = .7f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .4f),
            cursorColor = Wmv.cyan, focusedTextColor = Wmv.text, unfocusedTextColor = Wmv.text,
        ),
    )
}
