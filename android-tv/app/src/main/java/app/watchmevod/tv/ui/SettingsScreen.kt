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
import app.watchmevod.core.Screen
import app.watchmevod.core.LANGUAGES
import app.watchmevod.core.PER_SERVICE
import app.watchmevod.core.REGIONS
import app.watchmevod.core.UiState
import app.watchmevod.core.CloudActions
import app.watchmevod.core.data.CloudRecords
import androidx.compose.foundation.Canvas
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import java.text.DateFormat
import java.util.Date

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
    cloud: CloudActions,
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
                    "Rząd na ekranie Start z tym, co zaczęte – lista przychodzi z komputera (bezpośrednio albo przez serwer). Tu ustawiasz, ile pozycji " +
                        "pokazać z jednego serwisu (wspólne z komputerem). Które serwisy trafiają na listę, wybierasz na komputerze.",
                    fontSize = 14.sp, color = Wmv.muted,
                )
                Spacer(Modifier.height(12.dp))
                Pill("Z jednego serwisu: najwyżej ${settings?.continuePerService ?: 3}", { dialog = "perService" })
            }
        }
        item { ServerCard(state, cloud, onSyncNow) }
        if (state.cloud == null) item {
            Card {
                SectionTitle("Komputer bez serwera")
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
private fun Field(value: String, onChange: (String) -> Unit, hint: String, widthDp: Int, type: KeyboardType, password: Boolean = false) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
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

/** Serwer synchronizacji (Docker, np. na NAS-ie): jedno miejsce dla komputera, telefonu i telewizora. */
@Composable
private fun ServerCard(state: UiState, cloud: CloudActions, onSyncNow: () -> Unit) {
    val saved = remember(cloud.savedUrls) { CloudRecords.splitFields(cloud.savedUrls) }
    var local by rememberSaveable { mutableStateOf(saved.first) }
    var external by rememberSaveable { mutableStateOf(saved.second) }
    val address = CloudRecords.joinFields(local, external)
    val badAddress = CloudRecords.badField(local, false) || CloudRecords.badField(external, true)
    var withPassword by rememberSaveable { mutableStateOf(false) }
    var user by rememberSaveable { mutableStateOf("") }
    var pass by rememberSaveable { mutableStateOf("") }
    val afterLink = remember { FocusRequester() }
    Card {
        SectionTitle("Serwer synchronizacji")
        val c = state.cloud
        val link = state.link
        when {
            c != null -> {
                val last = if (c.lastSync > 0) DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(c.lastSync)) else "jeszcze nie"
                Text(
                    "Połączono z ${c.serverName} jako ${c.userName}. Moje platformy, region, język i „Oglądaj dalej” są wspólne " +
                        "z komputerem i telefonem. Ostatnia synchronizacja: $last" + (c.usingUrl?.let { " · $it" } ?: "") + ".",
                    fontSize = 14.sp, color = Wmv.text,
                )
                Spacer(Modifier.height(12.dp))
                Row {
                    Pill(if (state.syncBusy) "Synchronizuję…" else "Synchronizuj teraz", onSyncNow, Modifier.focusRequester(afterLink), active = true)
                    LaunchedEffect(c.userName) { runCatching { afterLink.requestFocus() } }
                    Spacer(Modifier.width(12.dp))
                    Pill("Wyloguj", cloud.logout)
                }
            }
            link != null -> {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    QrCode(link.qrUrl, 168)
                    Spacer(Modifier.width(24.dp))
                    Column {
                        Text("Kod połączenia", fontSize = 14.sp, color = Wmv.muted)
                        Text(link.code, fontSize = 40.sp, fontWeight = FontWeight.ExtraBold, color = Wmv.text, letterSpacing = 4.sp)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "Zeskanuj kod QR telefonem albo wpisz kod w WatchMeVod na komputerze (Ustawienia → Synchronizacja), " +
                                "na telefonie (Ustawienia → Serwer synchronizacji) albo w panelu serwera. Kod jest ważny 10 minut.",
                            fontSize = 14.sp, color = Wmv.muted,
                        )
                        Spacer(Modifier.height(12.dp))
                        // Przycisk „Połącz kodem” znika – fokus na „Anuluj”, a nie na przypadkowy element niżej.
                        Pill("Anuluj", cloud.linkCancel, Modifier.focusRequester(afterLink))
                        LaunchedEffect(link.code) { runCatching { afterLink.requestFocus() } }
                    }
                }
            }
            else -> {
                Text(
                    "Serwer WatchMeVod Sync (np. w Dockerze na NAS-ie) łączy komputer, telefon i telewizor w jedno konto. " +
                        "Adres lokalny działa w domu, zewnętrzny (np. domena) – poza domem; wystarczy jeden. Port dopiszesz po dwukropku " +
                        "(bez portu lokalny używa 47800). Telewizor połączysz kodem, bez wpisywania hasła.",
                    fontSize = 14.sp, color = Wmv.muted,
                )
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column {
                        Text("Adres lokalny", fontSize = 13.sp, color = Wmv.muted)
                        Spacer(Modifier.height(4.dp))
                        Field(local, { local = it.trim() }, "np. 192.168.1.20 albo 192.168.1.20:48000", 400, KeyboardType.Uri)
                    }
                    Spacer(Modifier.width(16.dp))
                    Column {
                        Text("Adres zewnętrzny (opcjonalnie)", fontSize = 13.sp, color = Wmv.muted)
                        Spacer(Modifier.height(4.dp))
                        Field(external, { external = it.trim() }, "np. wmv.twojadomena.pl", 400, KeyboardType.Uri)
                    }
                }
                if (badAddress) {
                    Spacer(Modifier.height(8.dp))
                    Text("Popraw adres – przykład: 192.168.1.20:47800 albo wmv.domena.pl.", fontSize = 14.sp, color = Wmv.pink)
                }
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Pill(if (state.syncBusy) "Łączę…" else "Połącz kodem", { if (!badAddress) cloud.linkStart(address) }, active = true)
                    Spacer(Modifier.width(12.dp))
                    Pill(if (withPassword) "Ukryj logowanie hasłem" else "Zaloguj hasłem", { withPassword = !withPassword })
                }
                if (withPassword) {
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Field(user, { user = it }, "Nazwa konta", 240, KeyboardType.Text)
                        Spacer(Modifier.width(12.dp))
                        Field(pass, { pass = it }, "Hasło", 240, KeyboardType.Password, password = true)
                        Spacer(Modifier.width(12.dp))
                        Pill("Zaloguj", { if (!badAddress) cloud.login(address, user, pass) }, active = true)
                    }
                }
            }
        }
        state.cloudMessage?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, fontSize = 14.sp, color = Wmv.cyan)
        }
    }
}

/** Kod QR rysowany bezpośrednio (biała ramka – czytelny dla aparatu telefonu). */
@Composable
private fun QrCode(text: String, sizeDp: Int) {
    val matrix = remember(text) { QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 2)) }
    Canvas(Modifier.size(sizeDp.dp).background(Color.White, RoundedCornerShape(10.dp))) {
        val n = matrix.width
        val cell = size.width / n
        for (y in 0 until n) for (x in 0 until n) {
            if (matrix[x, y]) drawRect(Color.Black, Offset(x * cell, y * cell), Size(cell + .5f, cell + .5f))
        }
    }
}
