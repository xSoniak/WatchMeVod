// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.watchmevod.core.LANGUAGES
import app.watchmevod.core.PER_SERVICE
import app.watchmevod.core.REGIONS
import app.watchmevod.core.UiState
import app.watchmevod.phone.BuildConfig

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    state: UiState,
    padding: PaddingValues,
    onToggle: (String) -> Unit,
    onRegion: (String) -> Unit,
    onLanguage: (String) -> Unit,
    onPerService: (Int) -> Unit,
    onPair: (String, String) -> Unit,
    onSyncNow: () -> Unit,
    onUnpair: () -> Unit,
) {
    val settings = state.settings
    var dialog by rememberSaveable { mutableStateOf<String?>(null) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = padding,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item { Brand(Modifier.padding(top = 8.dp)) }
        item {
            CardBox {
                SectionTitle("Moje platformy")
                Text(
                    "Zaznacz serwisy, które masz. Trafiają na górę ekranu Start i do filtra wyszukiwarki. Przygaszone nie mają aplikacji na telefonie." +
                        if (settings?.myPlatforms == null) " Na razie to zainstalowane aplikacje serwisów." else "",
                    fontSize = 13.sp, color = Wmv.muted,
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (s in state.services) {
                        val on = s.id in state.mine
                        FilterChip(
                            selected = on,
                            onClick = { onToggle(s.id) },
                            // Bez aplikacji na telefonie – nazwa przygaszona (wybrać i tak można).
                            label = { Text(s.name, color = if (on) Color.White else if (s.id in state.installed) Wmv.text else Wmv.muted) },
                            leadingIcon = if (on) ({ Icon(Icons.Filled.Check, null, Modifier.size(16.dp)) }) else null,
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = Wmv.violet, selectedLabelColor = Color.White,
                                selectedLeadingIconColor = Color.White, labelColor = Wmv.text,
                            ),
                        )
                    }
                }
            }
        }
        item {
            CardBox {
                SectionTitle("Region i język")
                Text("Region decyduje, które oferty pokazuje wyszukiwarka.", fontSize = 13.sp, color = Wmv.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = { dialog = "region" }) {
                        Text("Region: " + (REGIONS.firstOrNull { it.first == settings?.region }?.second ?: settings?.region.orEmpty()))
                    }
                    OutlinedButton(onClick = { dialog = "language" }) {
                        Text("Język: " + (LANGUAGES.firstOrNull { it.first == settings?.language }?.second ?: settings?.language.orEmpty()))
                    }
                }
            }
        }
        item {
            CardBox {
                SectionTitle("Oglądaj dalej")
                Text(
                    "Rząd na ekranie Start z tym, co zaczęte – lista przychodzi z komputera. Ile pozycji pokazać z jednego serwisu " +
                        "(wspólne z komputerem i telewizorem):",
                    fontSize = 13.sp, color = Wmv.muted,
                )
                val current = settings?.continuePerService ?: 3
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    PER_SERVICE.forEachIndexed { i, (n, _) ->
                        SegmentedButton(
                            selected = n == current,
                            onClick = { onPerService(n) },
                            shape = SegmentedButtonDefaults.itemShape(i, PER_SERVICE.size),
                            colors = SegmentedButtonDefaults.colors(
                                activeContainerColor = Wmv.violet, activeContentColor = Color.White,
                                inactiveContainerColor = Color.Transparent, inactiveContentColor = Wmv.text,
                            ),
                            icon = {},
                        ) { Text("$n") }
                    }
                }
            }
        }
        item { PairCard(state, onPair, onSyncNow, onUnpair) }
        item {
            CardBox {
                SectionTitle("O programie")
                Text(
                    "WatchMeVod ${BuildConfig.VERSION_NAME} – wolne oprogramowanie (GPL-3.0). Kafelki uruchamiają aplikacje serwisów " +
                        "zainstalowane na telefonie; WatchMeVod niczego nie odtwarza sam i nie obchodzi zabezpieczeń. Dane o filmach: JustWatch.",
                    fontSize = 13.sp, color = Wmv.muted,
                )
            }
        }
    }

    when (dialog) {
        "region" -> ChoiceDialog("Region", REGIONS, settings?.region ?: "PL", { onRegion(it); dialog = null }) { dialog = null }
        "language" -> ChoiceDialog("Język opisów", LANGUAGES, settings?.language ?: "pl-PL", { onLanguage(it); dialog = null }) { dialog = null }
    }
}

@Composable
private fun PairCard(state: UiState, onPair: (String, String) -> Unit, onSyncNow: () -> Unit, onUnpair: () -> Unit) {
    val link = state.settings?.sync
    val keyboard = LocalSoftwareKeyboardController.current
    var address by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3, cursorColor = Wmv.cyan,
        focusedContainerColor = Wmv.navy3.copy(alpha = .5f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .35f),
    )
    CardBox {
        SectionTitle("Połączenie z komputerem")
        if (link != null) {
            Text(
                "Połączono z komputerem ${link.pcName} (${link.host}:${link.port}). Moje platformy, region, język " +
                    "i limit „Oglądaj dalej” są wspólne; stąd też przychodzi lista „Oglądaj dalej”.",
                fontSize = 13.sp, color = Wmv.text,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = onSyncNow, enabled = !state.syncBusy, colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet)) {
                    Text(if (state.syncBusy) "Synchronizuję…" else "Synchronizuj teraz")
                }
                OutlinedButton(onClick = onUnpair) { Text("Rozłącz") }
            }
        } else {
            Text(
                "Na komputerze otwórz WatchMeVod → Ustawienia → Synchronizacja z TV, włącz ją i odczytaj adres oraz 6-cyfrowy kod. " +
                    "Telefon musi być w tej samej sieci Wi-Fi.",
                fontSize = 13.sp, color = Wmv.muted,
            )
            OutlinedTextField(
                value = address, onValueChange = { address = it.trim() },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                label = { Text("Adres komputera, np. 192.168.1.20") },
                shape = RoundedCornerShape(14.dp), colors = fieldColors,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = code, onValueChange = { v -> code = v.filter(Char::isDigit).take(6) },
                    modifier = Modifier.weight(1f), singleLine = true,
                    label = { Text("Kod (6 cyfr)") },
                    shape = RoundedCornerShape(14.dp), colors = fieldColors,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { keyboard?.hide(); onPair(address, code) }),
                )
                Spacer(Modifier.width(10.dp))
                Button(
                    onClick = { keyboard?.hide(); onPair(address, code) }, enabled = !state.syncBusy,
                    colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet),
                ) { Text("Połącz") }
            }
        }
        state.syncMessage?.let { Text(it, fontSize = 13.sp, color = Wmv.cyan) }
    }
}

@Composable
private fun <T> ChoiceDialog(title: String, options: List<Pair<T, String>>, selected: T, onPick: (T) -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Wmv.navy2,
        title = { Text(title, fontWeight = FontWeight.Bold) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                for ((value, label) in options) {
                    Row(
                        Modifier.fillMaxWidth().clickable { onPick(value) }.padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        RadioButton(value == selected, { onPick(value) }, colors = RadioButtonDefaults.colors(selectedColor = Wmv.cyan))
                        Text(label, fontSize = 15.sp, color = Wmv.text)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Zamknij") } },
    )
}
