// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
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
import app.watchmevod.core.I18n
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
    onUpdateCheck: () -> Unit = {},
    onUpdateInstall: () -> Unit = {},
    onSaveSite: (String?, String, String) -> String? = { _, _, _ -> null },
    onRemoveSite: (String) -> Unit = {},
) {
    val settings = state.settings
    var dialog by rememberSaveable { mutableStateOf<String?>(null) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val uiLanguage = remember { I18n.setting(context) }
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
                SectionTitle(tr("My platforms"))
                Text(
                    tr("Tick the services you have. They go to the top of the Start screen and into the search filter.") +
                        if (settings?.myPlatforms == null) tr(" For now these are the installed service apps.") else "",
                    fontSize = 14.sp, color = Wmv.muted,
                )
                Spacer(Modifier.height(12.dp))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for ((i, s) in state.services.filter { !it.custom }.withIndex()) {
                        val on = s.id in state.mine
                        val note = if (s.id in state.installed) "" else "  " + tr("· no app")
                        Pill((if (on) "✓  " else "") + s.name + note, { onToggle(s.id) },
                            if (i == 0) Modifier.focusRequester(first) else Modifier, active = on)
                    }
                }
            }
        }
        item {
            Card {
                SectionTitle(tr("Region and language"))
                Text(tr("The region decides which offers the search shows."), fontSize = 14.sp, color = Wmv.muted)
                Spacer(Modifier.height(12.dp))
                Row {
                    Pill(tr("Region: ") + (REGIONS.firstOrNull { it.first == settings?.region }?.second ?: settings?.region.orEmpty()), { dialog = "region" })
                    Spacer(Modifier.width(12.dp))
                    Pill(tr("Descriptions: ") + (LANGUAGES.firstOrNull { it.first == settings?.language }?.second ?: settings?.language.orEmpty()), { dialog = "language" })
                }
            }
        }
        item {
            Card {
                SectionTitle(tr("Continue watching"))
                Text(
                    tr("A row on the Start screen with what you have started – the list comes from the computer (directly or through the server). Here you set how many items to show from one service (shared with the computer). Which services go on the list is chosen on the computer."),
                    fontSize = 14.sp, color = Wmv.muted,
                )
                Spacer(Modifier.height(12.dp))
                Pill(tr("From one service: at most {n}", "n" to (settings?.continuePerService ?: 3)), { dialog = "perService" })
            }
        }
        item {
            Card {
                SectionTitle(tr("App language"))
                Text(tr("“System” follows the TV’s language: Polish if it is set to Polish, otherwise English."), fontSize = 14.sp, color = Wmv.muted)
                Spacer(Modifier.height(12.dp))
                Pill(tr("Language: ") + I18n.label(uiLanguage), { dialog = "ui" })
            }
        }
        item { SitesCard(state, onSaveSite, onRemoveSite) }
        item { ServerCard(state, cloud, onSyncNow) }
        if (state.cloud == null) item {
            Card {
                SectionTitle(tr("Computer without a server"))
                val link = settings?.sync
                if (link != null) {
                    Text(tr("Connected to the computer {name} ({addr}). My platforms, region, language and the “Continue watching” limit are shared.", "name" to link.pcName, "addr" to "${link.host}:${link.port}"),
                        fontSize = 14.sp, color = Wmv.text)
                    Spacer(Modifier.height(12.dp))
                    Row {
                        Pill(if (state.syncBusy) tr("Syncing…") else tr("Sync now"), onSyncNow, Modifier.focusRequester(syncBtn), active = true)
                        // Przycisk „Połącz” znika po sparowaniu – fokus przechodzi tutaj, a nie na przypadkowy element.
                        LaunchedEffect(link.host) { if (!linkedOnEntry) runCatching { syncBtn.requestFocus() } }
                        Spacer(Modifier.width(12.dp))
                        Pill(tr("Disconnect"), onUnpair)
                    }
                } else {
                    Text(
                        tr("On the computer open WatchMeVod → Settings → Sync, turn on sync on the local network and read the address and the 6-digit code."),
                        fontSize = 14.sp, color = Wmv.muted,
                    )
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Field(address, { address = it }, tr("Computer address, e.g. 192.168.1.20"), 360, KeyboardType.Uri)
                        Spacer(Modifier.width(12.dp))
                        Field(code, { code = it.filter(Char::isDigit).take(6) }, tr("Code (6 digits)"), 180, KeyboardType.NumberPassword)
                        Spacer(Modifier.width(12.dp))
                        Pill(if (state.syncBusy) tr("Connecting…") else tr("Connect"), { onPair(address, code) }, active = true)
                    }
                }
                state.syncMessage?.let {
                    Spacer(Modifier.height(12.dp))
                    Text(it, fontSize = 14.sp, color = Wmv.cyan)
                }
            }
        }
        item {
            // Aktualizacje z serwera synchronizacji: „Sprawdź” tylko sprawdza; pobranie i instalacja dopiero osobnym przyciskiem.
            val u = state.update
            Card {
                SectionTitle(tr("Updates"))
                Text(
                    tr("This TV: WatchMeVod {version}.", "version" to u.current.ifEmpty { BuildConfig.VERSION_NAME }) + " " +
                        if (state.cloud != null) tr("New versions come from your sync server.")
                        else tr("Updates come from your sync server – connect to it first."),
                    fontSize = 14.sp, color = Wmv.muted,
                )
                if (state.cloud != null) {
                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Pill(if (u.busy) tr("Please wait…") else tr("Check for updates"), { if (!u.busy) onUpdateCheck() }, active = true)
                        if (u.available && !u.busy) Pill(tr("Download and install"), onUpdateInstall)
                        u.progress?.let { p -> Text("${(p * 100).toInt()} %", fontSize = 16.sp, color = Wmv.text) }
                    }
                }
                u.message?.let {
                    Spacer(Modifier.height(10.dp))
                    Text(it, fontSize = 15.sp, color = Wmv.cyan)
                }
            }
        }
        item {
            Card {
                SectionTitle(tr("About"))
                Text(
                    tr("WatchMeVod {version} – free software (GPL-3.0). Tiles launch the service apps installed on the TV; WatchMeVod doesn’t play anything itself and doesn’t bypass any protection. Movie data: JustWatch.", "version" to BuildConfig.VERSION_NAME),
                    fontSize = 14.sp, color = Wmv.muted,
                )
            }
        }
    }

    when (dialog) {
        "region" -> OptionDialog(tr("Region"), REGIONS, settings?.region ?: "PL", onRegion) { dialog = null }
        "language" -> OptionDialog(tr("Description language"), LANGUAGES, settings?.language ?: "pl-PL", onLanguage) { dialog = null }
        "perService" -> OptionDialog(
            tr("Continue watching: from one service"), PER_SERVICE, settings?.continuePerService ?: 3, onPerService,
        ) { dialog = null }
        "ui" -> OptionDialog(tr("App language"), I18n.CHOICES.map { it to I18n.label(it) }, uiLanguage, {
            if (it != uiLanguage) {
                I18n.save(context, it)
                (context as? android.app.Activity)?.recreate()
            }
        }) { dialog = null }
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

/**
 * Własne strony (otwierają się we wbudowanej przeglądarce TV). Z serwerem synchronizacji wspólne
 * dla wszystkich urządzeń, bez niego zapisane tylko na tym telewizorze.
 */
@Composable
private fun SitesCard(state: UiState, onSave: (String?, String, String) -> String?, onRemove: (String) -> Unit) {
    var address by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val sites = state.services.filter { it.custom }
    Card {
        SectionTitle(tr("Your websites"))
        Text(
            if (state.cloud != null) tr("Any website with your own link. It shows up among your platforms here, on the computer, on the TV and in the browser version.")
            else tr("Any website with your own link. It shows up among your platforms.") + " " +
                tr("Saved only on this device. When you connect to a sync server, they move there and are shared with your other devices."),
            fontSize = 14.sp, color = Wmv.muted,
        )
        for (x in sites) {
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(x.name, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Wmv.text)
                    Text(x.home.orEmpty(), fontSize = 13.sp, color = Wmv.muted, maxLines = 1)
                }
                if (x.fromPc) Text(tr("From the computer"), fontSize = 14.sp, color = Wmv.muted)
                else Pill(tr("Remove"), { onRemove(x.id) })
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Field(address, { address = it; error = null }, tr("Website address"), 360, KeyboardType.Uri)
            Spacer(Modifier.width(12.dp))
            Field(name, { name = it; error = null }, tr("Name (optional)"), 240, KeyboardType.Text)
            Spacer(Modifier.width(12.dp))
            Pill(tr("Add website"), {
                error = onSave(null, name, address)
                if (error == null) { address = ""; name = "" }
            }, active = true)
        }
        error?.let {
            Spacer(Modifier.height(10.dp))
            Text(it, fontSize = 15.sp, color = Wmv.pink)
        }
    }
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
    val linkedOnEntry = remember { state.cloud != null }
    Card {
        SectionTitle(tr("Sync server"))
        val c = state.cloud
        val link = state.link
        when {
            c != null -> {
                val last = if (c.lastSync > 0) DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(c.lastSync)) else tr("not yet")
                Text(
                    tr("Connected to {server} as {name}. My platforms, region, language and “Continue watching” are shared with the computer and phone. Last sync: {last}", "server" to c.serverName, "name" to c.userName, "last" to last) +
                        (c.usingUrl?.let { " · $it" } ?: "") + ".",
                    fontSize = 14.sp, color = Wmv.text,
                )
                Spacer(Modifier.height(12.dp))
                Row {
                    Pill(if (state.syncBusy) tr("Syncing…") else tr("Sync now"), onSyncNow, Modifier.focusRequester(afterLink), active = true)
                    LaunchedEffect(c.userName) { if (!linkedOnEntry) runCatching { afterLink.requestFocus() } }
                    Spacer(Modifier.width(12.dp))
                    Pill(tr("Sign out"), cloud.logout)
                }
            }
            link != null -> {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    QrCode(link.qrUrl, 168)
                    Spacer(Modifier.width(24.dp))
                    Column {
                        Text(tr("Connection code"), fontSize = 14.sp, color = Wmv.muted)
                        Text(link.code, fontSize = 40.sp, fontWeight = FontWeight.ExtraBold, color = Wmv.text, letterSpacing = 4.sp)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            tr("Scan the QR code with your phone, or enter the code in WatchMeVod on the computer (Settings → Sync), on the phone (Settings → Sync server) or in the server panel. The code is valid for 10 minutes."),
                            fontSize = 14.sp, color = Wmv.muted,
                        )
                        Spacer(Modifier.height(12.dp))
                        // Przycisk „Połącz kodem” znika – fokus na „Anuluj”, a nie na przypadkowy element niżej.
                        Pill(tr("Cancel"), cloud.linkCancel, Modifier.focusRequester(afterLink))
                        LaunchedEffect(link.code) { runCatching { afterLink.requestFocus() } }
                    }
                }
            }
            else -> {
                Text(
                    tr("A WatchMeVod Sync server (e.g. in Docker on a NAS) joins your computer, phone and TV into one account. The local address works at home, the external one (e.g. a domain) away from home; one is enough. Add a port after a colon (without one, the local address uses 47800). You connect the TV with a code, without typing a password."),
                    fontSize = 14.sp, color = Wmv.muted,
                )
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column {
                        Text(tr("Local address"), fontSize = 13.sp, color = Wmv.muted)
                        Spacer(Modifier.height(4.dp))
                        Field(local, { local = it.trim() }, tr("e.g. 192.168.1.20 or 192.168.1.20:48000"), 400, KeyboardType.Uri)
                    }
                    Spacer(Modifier.width(16.dp))
                    Column {
                        Text(tr("External address (optional)"), fontSize = 13.sp, color = Wmv.muted)
                        Spacer(Modifier.height(4.dp))
                        Field(external, { external = it.trim() }, tr("e.g. wmv.yourdomain.com"), 400, KeyboardType.Uri)
                    }
                }
                if (badAddress) {
                    Spacer(Modifier.height(8.dp))
                    Text(tr("Fix the address – for example: 192.168.1.20:47800 or wmv.example.com."), fontSize = 14.sp, color = Wmv.pink)
                }
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Pill(if (state.syncBusy) tr("Connecting…") else tr("Connect with a code"), { if (!badAddress) cloud.linkStart(address) }, active = true)
                    Spacer(Modifier.width(12.dp))
                    Pill(if (withPassword) tr("Hide password sign-in") else tr("Sign in with a password"), { withPassword = !withPassword })
                }
                if (withPassword) {
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Field(user, { user = it }, tr("Account name"), 240, KeyboardType.Text)
                        Spacer(Modifier.width(12.dp))
                        Field(pass, { pass = it }, tr("Password"), 240, KeyboardType.Password, password = true)
                        Spacer(Modifier.width(12.dp))
                        Pill(tr("Sign in"), { if (!badAddress) cloud.login(address, user, pass) }, active = true)
                    }
                    Spacer(Modifier.height(8.dp))
                    Text(tr("Sign-ins from the computer (websites, Plex / Jellyfin) reach the TV encrypted – after a password sign-in, or after a code approved on a device that knows your account password."), fontSize = 13.sp, color = Wmv.muted)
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
