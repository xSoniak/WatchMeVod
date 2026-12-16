// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import androidx.compose.foundation.background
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
import androidx.compose.runtime.remember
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
import app.watchmevod.core.I18n
import app.watchmevod.core.LANGUAGES
import androidx.compose.ui.platform.LocalContext
import app.watchmevod.core.PER_SERVICE
import app.watchmevod.core.REGIONS
import app.watchmevod.core.UiState
import app.watchmevod.core.CloudActions
import app.watchmevod.core.data.CloudRecords
import app.watchmevod.core.data.AdminUser
import app.watchmevod.core.data.Tonight
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.text.input.PasswordVisualTransformation
import java.text.DateFormat
import java.util.Date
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
    cloud: CloudActions,
    canEditSites: Boolean,
    onSaveSite: SaveSite,
    onRemoveSite: (String) -> Unit,
    onTonightCount: (Int) -> Unit = {},
    onUpdateCheck: () -> Unit = {},
    onUpdateInstall: () -> Unit = {},
) {
    val settings = state.settings
    var dialog by rememberSaveable { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val uiLanguage = remember { I18n.setting(context) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = padding,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item { Brand(Modifier.padding(top = 8.dp)) }
        item {
            CardBox {
                SectionTitle(tr("My platforms"))
                Text(
                    tr("Tick the services you have. They go to the top of the Start screen and into the search filter. Dimmed ones have no app on this phone.") +
                        if (settings?.myPlatforms == null) tr(" For now these are the installed service apps.") else "",
                    fontSize = 13.sp, color = Wmv.muted,
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (s in state.services.filter { !it.custom }) {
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
        item { SitesCard(state, canEditSites, onSaveSite, onRemoveSite) }
        item {
            CardBox {
                SectionTitle(tr("Region and language"))
                Text(tr("The region decides which offers the search shows."), fontSize = 13.sp, color = Wmv.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(onClick = { dialog = "region" }) {
                        Text(tr("Region: ") + (REGIONS.firstOrNull { it.first == settings?.region }?.second ?: settings?.region.orEmpty()))
                    }
                    OutlinedButton(onClick = { dialog = "language" }) {
                        Text(tr("Descriptions: ") + (LANGUAGES.firstOrNull { it.first == settings?.language }?.second ?: settings?.language.orEmpty()))
                    }
                }
            }
        }
        item {
            CardBox {
                SectionTitle(tr("Continue watching"))
                Text(
                    tr("A row on the Start screen with what you have started – the list comes from the computer (directly or through the server). How many items to show from one service (shared with the computer and TV):"),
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
        item {
            CardBox {
                SectionTitle(tr("Tonight"))
                Text(tr("How many films or series one draw gives (also “For two”):"), fontSize = 13.sp, color = Wmv.muted)
                val count = settings?.tonightCount ?: Tonight.DEFAULT_COUNT
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    Tonight.COUNTS.forEachIndexed { i, n ->
                        SegmentedButton(
                            selected = n == count,
                            onClick = { onTonightCount(n) },
                            shape = SegmentedButtonDefaults.itemShape(i, Tonight.COUNTS.size),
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
        item {
            CardBox {
                SectionTitle(tr("App language"))
                Text(tr("“System” follows the phone’s language: Polish if it is set to Polish, otherwise English."), fontSize = 13.sp, color = Wmv.muted)
                OutlinedButton(onClick = { dialog = "ui" }) { Text(tr("Language: ") + I18n.label(uiLanguage)) }
            }
        }
        item { ServerCard(state, cloud, onSyncNow) }
        if (state.cloud?.admin == true) item { HouseholdCard(state, cloud) }
        if (state.cloud != null) item { JellyfinCard(state, cloud) }
        if (state.cloud != null) item { PlexCard(state, cloud) }
        if (state.cloud == null) item { PairCard(state, onPair, onSyncNow, onUnpair) }
        item { UpdateCard(state, onUpdateCheck, onUpdateInstall) }
        item {
            CardBox {
                SectionTitle(tr("About"))
                Text(
                    tr("WatchMeVod {version} – free software (GPL-3.0). Tiles launch the service apps installed on the phone; WatchMeVod doesn’t play anything itself and doesn’t bypass any protection. Movie data: JustWatch.", "version" to BuildConfig.VERSION_NAME),
                    fontSize = 13.sp, color = Wmv.muted,
                )
            }
        }
    }

    when (dialog) {
        "region" -> ChoiceDialog(tr("Region"), REGIONS, settings?.region ?: "PL", { onRegion(it); dialog = null }) { dialog = null }
        "language" -> ChoiceDialog(tr("Description language"), LANGUAGES, settings?.language ?: "pl-PL", { onLanguage(it); dialog = null }) { dialog = null }
        "ui" -> ChoiceDialog(tr("App language"), I18n.CHOICES.map { it to I18n.label(it) }, uiLanguage, {
            dialog = null
            if (it != uiLanguage) {
                I18n.save(context, it)
                (context as? android.app.Activity)?.recreate()
            }
        }) { dialog = null }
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
        SectionTitle(tr("Computer without a server"))
        if (link != null) {
            Text(
                tr("Connected to the computer {name} ({addr}). My platforms, region, language and the “Continue watching” limit are shared; the “Continue watching” list comes from here too.", "name" to link.pcName, "addr" to "${link.host}:${link.port}"),
                fontSize = 13.sp, color = Wmv.text,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = onSyncNow, enabled = !state.syncBusy, colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet)) {
                    Text(if (state.syncBusy) tr("Syncing…") else tr("Sync now"))
                }
                OutlinedButton(onClick = onUnpair) { Text(tr("Disconnect")) }
            }
        } else {
            Text(
                tr("On the computer open WatchMeVod → Settings → Sync, turn on sync on the local network and read the address and the 6-digit code. The phone must be on the same Wi-Fi network."),
                fontSize = 13.sp, color = Wmv.muted,
            )
            OutlinedTextField(
                value = address, onValueChange = { address = it.trim() },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                label = { Text(tr("Computer address, e.g. 192.168.1.20")) },
                shape = RoundedCornerShape(14.dp), colors = fieldColors,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = code, onValueChange = { v -> code = v.filter(Char::isDigit).take(6) },
                    modifier = Modifier.weight(1f), singleLine = true,
                    label = { Text(tr("Code (6 digits)")) },
                    shape = RoundedCornerShape(14.dp), colors = fieldColors,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { keyboard?.hide(); onPair(address, code) }),
                )
                Spacer(Modifier.width(10.dp))
                Button(
                    onClick = { keyboard?.hide(); onPair(address, code) }, enabled = !state.syncBusy,
                    colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet),
                ) { Text(tr("Connect")) }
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
        confirmButton = { TextButton(onClick = onDismiss) { Text(tr("Close")) } },
    )
}

/** Serwer synchronizacji (Docker, np. na NAS-ie): jedno konto dla komputera, telefonu i telewizora. */
@Composable
private fun ServerCard(state: UiState, cloud: CloudActions, onSyncNow: () -> Unit) {
    val keyboard = LocalSoftwareKeyboardController.current
    val saved = remember(cloud.savedUrls) { CloudRecords.splitFields(cloud.savedUrls) }
    var local by rememberSaveable { mutableStateOf(saved.first) }
    var external by rememberSaveable { mutableStateOf(saved.second) }
    val address = CloudRecords.joinFields(local, external)
    val badAddress = CloudRecords.badField(local, false) || CloudRecords.badField(external, true)
    var user by rememberSaveable { mutableStateOf("") }
    var pass by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var editUrls by rememberSaveable { mutableStateOf(false) }
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3, cursorColor = Wmv.cyan,
        focusedContainerColor = Wmv.navy3.copy(alpha = .5f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .35f),
    )
    val violet = ButtonDefaults.buttonColors(containerColor = Wmv.violet)
    CardBox {
        SectionTitle(tr("Sync server"))
        val c = state.cloud
        if (c != null) {
            val last = if (c.lastSync > 0) DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(c.lastSync)) else tr("not yet")
            Text(
                tr("Connected to {server} as {name}. My platforms, region, language and “Continue watching” are shared with the computer and TV. Last sync: {last}", "server" to c.serverName, "name" to c.userName, "last" to last) +
                    (c.usingUrl?.let { " · $it" } ?: "") + ".",
                fontSize = 13.sp, color = Wmv.text,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = onSyncNow, enabled = !state.syncBusy, colors = violet) { Text(if (state.syncBusy) tr("Syncing…") else tr("Sync now")) }
                OutlinedButton(onClick = cloud.logout) { Text(tr("Sign out")) }
            }
            Text(tr("Connect a TV: enter the code from the TV screen."), fontSize = 13.sp, color = Wmv.muted)
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    // Bez zmiany wielkości liter w trakcie pisania (klawiatura gubiłaby znaki) – serwer i tak ją pomija.
                    value = code, onValueChange = { v -> code = v.filter { it.isLetterOrDigit() || it == '-' }.take(9) },
                    modifier = Modifier.weight(1f), singleLine = true, label = { Text(tr("Code, e.g. ABCD-EFGH")) },
                    shape = RoundedCornerShape(14.dp), colors = fieldColors,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done,
                        capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.Characters, autoCorrectEnabled = false,
                    ),
                    keyboardActions = KeyboardActions(onDone = { keyboard?.hide(); cloud.approve(code); code = "" }),
                )
                Spacer(Modifier.width(10.dp))
                Button(onClick = { keyboard?.hide(); cloud.approve(code); code = "" }, enabled = code.length >= 8, colors = violet) { Text(tr("Connect")) }
            }
            if (editUrls) {
                AddressFields(local, { local = it }, external, { external = it }, fieldColors)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(onClick = { cloud.setUrls(address); editUrls = false }, enabled = !badAddress && address.isNotEmpty(), colors = violet) { Text(tr("Save addresses")) }
                    TextButton(onClick = { editUrls = false }) { Text(tr("Cancel")) }
                }
            } else {
                val (l, e) = CloudRecords.splitFields(c.urls)
                TextButton(onClick = { local = l; external = e; editUrls = true }) {
                    Text(
                        tr("Local address: {local} · external: {ext} (change)", "local" to l.ifEmpty { "–" }, "ext" to e.ifEmpty { "–" }),
                        fontSize = 12.sp, color = Wmv.muted,
                    )
                }
            }
        } else {
            Text(
                tr("A WatchMeVod Sync server (e.g. in Docker on a NAS) joins your computer, phone and TV into one account. The local address works at home, the external one (e.g. a domain) away from home. One of them is enough."),
                fontSize = 13.sp, color = Wmv.muted,
            )
            AddressFields(local, { local = it }, external, { external = it }, fieldColors)
            OutlinedTextField(
                value = user, onValueChange = { user = it.trim() },
                modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text(tr("Account name")) },
                shape = RoundedCornerShape(14.dp), colors = fieldColors,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
            )
            OutlinedTextField(
                value = pass, onValueChange = { pass = it },
                modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text(tr("Password")) },
                visualTransformation = PasswordVisualTransformation(),
                shape = RoundedCornerShape(14.dp), colors = fieldColors,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (!badAddress) { keyboard?.hide(); cloud.login(address, user, pass) } }),
            )
            Button(onClick = { keyboard?.hide(); cloud.login(address, user, pass) }, enabled = !state.syncBusy && !badAddress, colors = violet) {
                Text(if (state.syncBusy) tr("Connecting…") else tr("Sign in"))
            }
        }
        state.cloudMessage?.let { Text(it, fontSize = 13.sp, color = Wmv.cyan) }
    }
}

/**
 * Logowanie do Jellyfin wpisane na telefonie (bez komputera): token idzie zaszyfrowany na konto,
 * więc wyszukiwarka na telefonie, TV, w panelu i na komputerze szuka też w bibliotece.
 */
@Composable
private fun JellyfinCard(state: UiState, cloud: CloudActions) {
    val keyboard = LocalSoftwareKeyboardController.current
    val c = state.cloud ?: return
    val jf = c.jellyfin
    var editing by rememberSaveable { mutableStateOf(false) }
    var local by rememberSaveable { mutableStateOf("") }
    var remote by rememberSaveable { mutableStateOf("") }
    var user by rememberSaveable { mutableStateOf("") }
    var pass by rememberSaveable { mutableStateOf("") }
    var account by rememberSaveable { mutableStateOf("") }
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3, cursorColor = Wmv.cyan,
        focusedContainerColor = Wmv.navy3.copy(alpha = .5f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .35f),
    )
    val violet = ButtonDefaults.buttonColors(containerColor = Wmv.violet)
    // Po udanym połączeniu formularz się zamyka.
    androidx.compose.runtime.LaunchedEffect(state.libSaved) {
        if (state.libSaved > 0) {
            editing = false
            pass = ""
            account = ""
        }
    }
    CardBox {
        SectionTitle(tr("Your Jellyfin"))
        Text(
            tr("Sign in to your Jellyfin server once – then the search on all your devices (phone, TV, web panel and the computer) also shows what you have in your library. The sign-in is encrypted with your account key, the sync server can’t read it."),
            fontSize = 13.sp, color = Wmv.muted,
        )
        val address = listOf(jf.local, jf.remote).filter { it.isNotEmpty() }.joinToString(" · ")
        Text(
            when {
                jf.signedIn -> tr("Connected: {address}", "address" to address.ifEmpty { "–" })
                address.isNotEmpty() -> tr("Address: {address} – not signed in yet.", "address" to address)
                else -> tr("Not connected.")
            },
            fontSize = 13.sp, color = Wmv.text,
        )
        if (editing) {
            LibField(local, { local = it.trim() }, tr("Address at home"), fieldColors, "192.168.1.20:8096", type = KeyboardType.Uri)
            LibField(remote, { remote = it.trim() }, tr("Address away from home (optional)"), fieldColors, "https://jellyfin.example.com", type = KeyboardType.Uri)
            LibField(user, { user = it }, tr("Jellyfin user"), fieldColors)
            LibField(pass, { pass = it }, tr("Jellyfin password"), fieldColors, password = true)
            if (!c.hasKey) {
                LibField(account, { account = it }, tr("Your WatchMeVod account password"), fieldColors, password = true)
                Text(tr("Needed once – this phone doesn’t know your account key yet."), fontSize = 12.sp, color = Wmv.muted)
            }
            Text(tr("The Jellyfin password isn’t saved anywhere – only the sign-in token, encrypted."), fontSize = 12.sp, color = Wmv.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(
                    onClick = { keyboard?.hide(); cloud.libraryConnect(local, remote, user, pass, account) },
                    enabled = !state.libBusy, colors = violet,
                ) { Text(if (state.libBusy && state.libFor == "jellyfin") tr("Connecting…") else tr("Connect")) }
                TextButton(onClick = { editing = false }) { Text(tr("Cancel")) }
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = { local = jf.local; remote = jf.remote; editing = true }, colors = violet) {
                    Text(if (jf.signedIn) tr("Change") else tr("Connect Jellyfin"))
                }
                if (jf.signedIn) OutlinedButton(onClick = { cloud.libraryForget("jellyfin") }) { Text(tr("Forget the sign-in")) }
            }
        }
        state.libMessage?.takeIf { state.libFor == "jellyfin" }?.let { Text(it, fontSize = 13.sp, color = Wmv.cyan) }
    }
}

/** Plex bez komputera: logowanie na stronie Plex (PIN plex.tv), serwer i adresy z konta Plex. */
@Composable
private fun PlexCard(state: UiState, cloud: CloudActions) {
    val c = state.cloud ?: return
    val px = c.plex
    var asking by rememberSaveable { mutableStateOf(false) }
    var account by rememberSaveable { mutableStateOf("") }
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3, cursorColor = Wmv.cyan,
        focusedContainerColor = Wmv.navy3.copy(alpha = .5f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .35f),
    )
    val violet = ButtonDefaults.buttonColors(containerColor = Wmv.violet)
    androidx.compose.runtime.LaunchedEffect(state.libSaved) {
        if (state.libSaved > 0) {
            asking = false
            account = ""
        }
    }
    CardBox {
        SectionTitle(tr("Your Plex"))
        Text(
            tr("Sign in to Plex on the Plex website – WatchMeVod finds your server by itself, and the search on all your devices also shows what you have in your Plex library. WatchMeVod never sees your Plex password."),
            fontSize = 13.sp, color = Wmv.muted,
        )
        val address = listOf(px.local, px.remote).filter { it.isNotEmpty() }.joinToString(" · ")
        Text(
            when {
                px.signedIn -> tr("Connected: {address}", "address" to address.ifEmpty { "–" })
                else -> tr("Not connected.")
            },
            fontSize = 13.sp, color = Wmv.text,
        )
        if (asking && !c.hasKey) {
            LibField(account, { account = it }, tr("Your WatchMeVod account password"), fieldColors, password = true)
            Text(tr("Needed once – this phone doesn’t know your account key yet."), fontSize = 12.sp, color = Wmv.muted)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (state.libBusy && state.libFor == "plex") {
                OutlinedButton(onClick = cloud.plexCancel) { Text(tr("Cancel")) }
            } else {
                Button(
                    onClick = {
                        if (!c.hasKey && !asking) asking = true
                        else { asking = false; cloud.plexConnect(account) }
                    },
                    enabled = !state.libBusy, colors = violet,
                ) { Text(if (px.signedIn) tr("Change") else tr("Connect Plex")) }
                if (px.signedIn) OutlinedButton(onClick = { cloud.libraryForget("plex") }) { Text(tr("Forget the sign-in")) }
            }
        }
        state.libMessage?.takeIf { state.libFor == "plex" }?.let { Text(it, fontSize = 13.sp, color = Wmv.cyan) }
    }
}

@Composable
private fun LibField(
    value: String, onChange: (String) -> Unit, label: String, colors: androidx.compose.material3.TextFieldColors,
    placeholder: String? = null, password: Boolean = false, type: KeyboardType = KeyboardType.Text,
) {
    OutlinedTextField(
        value = value, onValueChange = onChange,
        modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text(label) },
        placeholder = placeholder?.let { p -> { Text(p) } },
        visualTransformation = if (password) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        shape = RoundedCornerShape(14.dp), colors = colors,
        keyboardOptions = KeyboardOptions(keyboardType = if (password) KeyboardType.Password else type, imeAction = ImeAction.Next, autoCorrectEnabled = false),
    )
}

/** Dwa pola adresu serwera. Port można dopisać po dwukropku (np. 192.168.1.20:48000). */
@Composable
private fun AddressFields(
    local: String, onLocal: (String) -> Unit,
    external: String, onExternal: (String) -> Unit,
    colors: androidx.compose.material3.TextFieldColors,
) {
    val badLocal = CloudRecords.badField(local, false)
    val badExternal = CloudRecords.badField(external, true)
    OutlinedTextField(
        value = local, onValueChange = { onLocal(it.trim()) },
        modifier = Modifier.fillMaxWidth(), singleLine = true,
        label = { Text(tr("Local address")) },
        placeholder = { Text(tr("192.168.1.20  (default port 47800)")) },
        isError = badLocal,
        supportingText = if (badLocal) ({ Text(tr("Invalid address. Example: 192.168.1.20 or 192.168.1.20:48000")) }) else null,
        shape = RoundedCornerShape(14.dp), colors = colors,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next, autoCorrectEnabled = false),
    )
    OutlinedTextField(
        value = external, onValueChange = { onExternal(it.trim()) },
        modifier = Modifier.fillMaxWidth(), singleLine = true,
        label = { Text(tr("External address")) },
        placeholder = { Text(tr("wmv.yourdomain.com  (optional)")) },
        isError = badExternal,
        supportingText = if (badExternal) ({ Text(tr("Invalid address. Example: wmv.example.com or https://wmv.example.com:8443")) }) else null,
        shape = RoundedCornerShape(14.dp), colors = colors,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next, autoCorrectEnabled = false),
    )
}

/** Konta domowników – to samo co w panelu www, widoczne tylko dla administratora. */
@Composable
private fun HouseholdCard(state: UiState, cloud: CloudActions) {
    val u = state.users
    val me = state.cloud?.userId
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(Unit) { if (!u.loaded) cloud.usersLoad() }
    var name by rememberSaveable { mutableStateOf("") }
    var pass by rememberSaveable { mutableStateOf("") }
    var isAdmin by rememberSaveable { mutableStateOf(false) }
    var resetFor by remember { mutableStateOf<AdminUser?>(null) }
    var deleteFor by remember { mutableStateOf<AdminUser?>(null) }
    LaunchedEffect(u.added) { if (u.added > 0) { name = ""; pass = ""; isAdmin = false } }
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3, cursorColor = Wmv.cyan,
        focusedContainerColor = Wmv.navy3.copy(alpha = .5f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .35f),
    )
    val dateFmt = remember { DateFormat.getDateInstance(DateFormat.MEDIUM) }
    CardBox {
        SectionTitle(tr("Household accounts"))
        Text(
            tr("You are the administrator: add accounts for the rest of your household. Each person signs in with their own account, so their platforms and “Continue watching” stay their own."),
            fontSize = 13.sp, color = Wmv.muted,
        )
        if (!u.loaded && u.busy) Text(tr("Loading…"), fontSize = 13.sp, color = Wmv.muted)
        for (x in u.list) {
            Column(Modifier.fillMaxWidth().background(Wmv.navy3.copy(alpha = .35f), RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(x.name, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
                    if (x.admin) {
                        Spacer(Modifier.width(8.dp))
                        Text(
                            tr("administrator"),
                            Modifier.background(Wmv.violet, RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp),
                            fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color.White,
                        )
                    }
                    if (x.id == me) Text("  " + tr("(you)"), fontSize = 13.sp, color = Wmv.muted)
                }
                Text(
                    tr("Devices: {n} · since {since}", "n" to x.devices, "since" to dateFmt.format(Date(x.createdAt))),
                    fontSize = 12.sp, color = Wmv.muted,
                )
                if (x.id != me) Row {
                    TextButton(onClick = { resetFor = x }, enabled = !u.busy) { Text(tr("New password"), color = Wmv.cyan) }
                    TextButton(onClick = { deleteFor = x }, enabled = !u.busy) { Text(tr("Remove"), color = Color(0xFFFF6B8A)) }
                }
            }
        }
        Text(tr("Add account"), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Wmv.text, modifier = Modifier.padding(top = 4.dp))
        OutlinedTextField(
            value = name, onValueChange = { name = it.take(40) },
            modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text(tr("Name")) },
            shape = RoundedCornerShape(14.dp), colors = fieldColors,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next, autoCorrectEnabled = false),
        )
        OutlinedTextField(
            value = pass, onValueChange = { pass = it },
            modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text(tr("Password (min. 8)")) },
            visualTransformation = PasswordVisualTransformation(),
            shape = RoundedCornerShape(14.dp), colors = fieldColors,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { keyboard?.hide() }),
        )
        Row(Modifier.clickable { isAdmin = !isAdmin }, verticalAlignment = Alignment.CenterVertically) {
            Checkbox(isAdmin, { isAdmin = it }, colors = CheckboxDefaults.colors(checkedColor = Wmv.violet))
            Text(tr("administrator (can manage accounts)"), fontSize = 14.sp, color = Wmv.text)
        }
        Button(
            onClick = { keyboard?.hide(); cloud.userAdd(name, pass, isAdmin) },
            enabled = !u.busy && name.isNotBlank() && pass.length >= 8,
            colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet),
        ) { Text(if (u.busy) tr("Please wait…") else tr("Add")) }
        u.message?.let { Text(it, fontSize = 13.sp, color = Wmv.cyan) }
    }

    resetFor?.let { x ->
        var p by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { resetFor = null },
            containerColor = Wmv.navy2,
            title = { Text(tr("New password"), fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        tr("New password for {name}. The saved service sign-ins of this account will be lost (they are encrypted with the old password).", "name" to x.name),
                        fontSize = 14.sp, color = Wmv.text,
                    )
                    OutlinedTextField(
                        value = p, onValueChange = { p = it }, singleLine = true, label = { Text(tr("Password (min. 8)")) },
                        visualTransformation = PasswordVisualTransformation(), shape = RoundedCornerShape(14.dp), colors = fieldColors,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    )
                }
            },
            confirmButton = { TextButton(onClick = { cloud.userPassword(x.id, p); resetFor = null }, enabled = p.length >= 8) { Text(tr("Set")) } },
            dismissButton = { TextButton(onClick = { resetFor = null }) { Text(tr("Cancel")) } },
        )
    }
    deleteFor?.let { x ->
        AlertDialog(
            onDismissRequest = { deleteFor = null },
            containerColor = Wmv.navy2,
            title = { Text(tr("Remove"), fontWeight = FontWeight.Bold) },
            text = { Text(tr("Delete the account {name} together with its sync data?", "name" to x.name), fontSize = 14.sp, color = Wmv.text) },
            confirmButton = { TextButton(onClick = { cloud.userDelete(x.id); deleteFor = null }) { Text(tr("Remove"), color = Color(0xFFFF6B8A)) } },
            dismissButton = { TextButton(onClick = { deleteFor = null }) { Text(tr("Cancel")) } },
        )
    }
}

/** Aktualizacje z serwera synchronizacji: przycisk „Sprawdź aktualizację”, postęp pobierania, instalacja. */
@Composable
private fun UpdateCard(state: UiState, onCheck: () -> Unit, onInstall: () -> Unit) {
    val u = state.update
    CardBox {
        SectionTitle(tr("Updates"))
        Text(
            tr("This phone: WatchMeVod {version}.", "version" to u.current.ifEmpty { BuildConfig.VERSION_NAME }) + " " +
                if (state.cloud != null) tr("New versions come from your sync server.")
                else tr("Updates come from your sync server – connect to it first."),
            fontSize = 13.sp, color = Wmv.muted,
        )
        if (state.cloud != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(onClick = onCheck, enabled = !u.busy, colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet)) {
                    Text(if (u.busy) tr("Please wait…") else tr("Check for updates"))
                }
                if (u.ready && !u.busy) OutlinedButton(onClick = onInstall) { Text(tr("Install")) }
            }
            u.progress?.let { p ->
                androidx.compose.material3.LinearProgressIndicator(
                    progress = { p }, modifier = Modifier.fillMaxWidth(), color = Wmv.cyan, trackColor = Wmv.navy3,
                )
            }
        }
        u.message?.let { Text(it, fontSize = 13.sp, color = Wmv.cyan) }
    }
}
