// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import android.content.Intent
import android.speech.RecognizerIntent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.activity.compose.BackHandler
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import app.watchmevod.core.Screen
import app.watchmevod.core.SearchView
import app.watchmevod.core.UiState
import app.watchmevod.core.data.LibItem
import androidx.compose.foundation.lazy.items
import app.watchmevod.core.data.JustWatch
import app.watchmevod.core.data.Kind
import app.watchmevod.core.data.Provider
import app.watchmevod.core.data.Title
import coil3.compose.AsyncImage
import androidx.compose.ui.draw.clip

@Composable
fun SearchScreen(
    state: UiState,
    view: SearchView,
    libraryNote: String,
    onQuery: (String) -> Unit,
    onSearch: (String) -> Unit,
    onOnlyMine: (Boolean) -> Unit,
    onWithLibrary: (Boolean) -> Unit,
    onOpen: (Title, Provider) -> Unit,
    onOpenLib: (LibItem) -> Unit,
    onEpisodes: (Title) -> Unit,
    onNav: (Screen) -> Unit,
) {
    val results = view.rows
    val s = state.search
    val field = remember { FocusRequester() }
    val firstCard = remember { FocusRequester() }
    // Pilot chodzi po całych kartach filmów; OK otwiera kartę i dopiero wtedy da się wybrać serwis.
    var open by remember { mutableStateOf<String?>(null) }
    var backTo by remember { mutableStateOf<String?>(null) }
    BackHandler(enabled = open != null) { backTo = open; open = null }
    val keyboard = LocalSoftwareKeyboardController.current
    val context = LocalContext.current
    val voiceIntent = remember {
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, state.settings?.language ?: "pl-PL")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, tr("Say a movie or show title"))
    }
    val canVoice = remember { voiceIntent.resolveActivity(context.packageManager) != null }
    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val text = r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        if (!text.isNullOrBlank()) { onQuery(text); onSearch(text) }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 48.dp, end = 48.dp, top = 24.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            TopBar(Screen.SEARCH, onNav)
        }
        item {
            Column(
                Modifier.fillMaxWidth().onFocusChanged { if (it.hasFocus) open = null },
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                if (!s.searched) {
                    Spacer(Modifier.height(48.dp))
                    Text(tr("Where can I watch it?"), style = TextStyle(fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, brush = Wmv.grad))
                    Spacer(Modifier.height(8.dp))
                    Text(
                        tr("Type or say a title – I’ll show which services have it in a subscription, to rent or to buy."),
                        Modifier.widthIn(max = 620.dp), fontSize = 16.sp, color = Wmv.muted, textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(28.dp))
                }
                Row(Modifier.widthIn(max = 820.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = s.query,
                        onValueChange = onQuery,
                        modifier = Modifier.weight(1f).focusRequester(field).tvTextField(),
                        singleLine = true,
                        textStyle = TextStyle(fontSize = 18.sp, color = Wmv.text),
                        placeholder = { androidx.compose.material3.Text(tr("Movie or show title"), fontSize = 18.sp, color = Wmv.muted) },
                        leadingIcon = { androidx.compose.material3.Icon(Icons.Filled.Search, null, tint = Wmv.muted) },
                        shape = RoundedCornerShape(50),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3,
                            focusedContainerColor = Wmv.navy3.copy(alpha = .7f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .5f),
                            cursorColor = Wmv.cyan, focusedTextColor = Wmv.text, unfocusedTextColor = Wmv.text,
                        ),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { keyboard?.hide(); onSearch(s.query) }),
                    )
                    Spacer(Modifier.width(14.dp))
                    Pill(tr("Search"), { keyboard?.hide(); onSearch(s.query) }, active = true)
                    if (canVoice) {
                        Spacer(Modifier.width(10.dp))
                        Pill(tr("Speak"), { voice.launch(voiceIntent) }, leading = { Icon(Icons.Filled.Mic, null, Modifier.size(18.dp)) })
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Pill(
                        if (s.onlyMine) "✓  " + tr("Only my platforms") else tr("Only my platforms"),
                        { onOnlyMine(!s.onlyMine) }, active = s.onlyMine,
                    )
                    if (s.libraryAvailable || state.cloud?.library == true) {
                        Spacer(Modifier.width(12.dp))
                        val label = tr("Also on my Plex / Jellyfin")
                        Pill(if (s.withLibrary) "✓  $label" else label, { onWithLibrary(!s.withLibrary) }, active = s.withLibrary)
                    }
                    Spacer(Modifier.width(18.dp))
                    val status = when {
                        s.loading -> tr("Searching for “{q}”…", "q" to s.query)
                        s.error != null -> s.error.orEmpty() + libraryNote
                        s.searched -> "“${s.query}”: " + trn(view.count, "{n} result", "{n} results") +
                            view.hidden.let { if (it > 0) tr(" (hidden: {n} – not in a subscription on your platforms)", "n" to it) else "" } + libraryNote
                        else -> ""
                    }
                    Text(status, fontSize = 15.sp, color = Wmv.muted)
                }
            }
        }
        items(view.libOnly, key = { "lib:" + it.serviceId + it.key }) {
            LibCard(it, state, onOpenLib, if (it === view.libOnly.first()) firstCard else null) { open = null }
        }
        itemsIndexed(results, key = { _, r -> r.first.id }) { i, (t, lib) ->
            ResultCard(
                t, lib, state, onOpen, onOpenLib, onEpisodes,
                first = if (i == 0 && view.libOnly.isEmpty()) firstCard else null,
                opened = open == t.id,
                onOpenCard = { open = t.id },
                onCardFocus = { if (open != t.id) open = null },
                refocus = backTo == t.id,
                onRefocused = { backTo = null },
            )
        }
        if (s.searched && results.isNotEmpty()) item {
            Text(tr("Movie and availability data: JustWatch. WatchMeVod is not affiliated with JustWatch or with the VOD services."),
                fontSize = 13.sp, color = Wmv.muted)
        }
    }
    LaunchedEffect(Unit) { if (!s.searched) runCatching { field.requestFocus() } }
    // Po wyszukaniu pilot od razu trafia na pierwszą kartę, a nie zostaje w polu tekstowym.
    LaunchedEffect(s.loading, results.firstOrNull()?.first?.id, view.libOnly.size) {
        if (!s.loading && (results.isNotEmpty() || view.libOnly.isNotEmpty())) { open = null; runCatching { firstCard.requestFocus() } }
    }
}

/** Karta wyniku jako jeden element dla pilota: ramka przy fokusie, OK odsłania pastylki serwisów. */
@Composable
private fun CardSurface(
    onClick: () -> Unit,
    modifier: Modifier,
    opened: Boolean,
    content: @Composable () -> Unit,
) {
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(18.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (opened) Wmv.navy2 else Wmv.navy2.copy(alpha = .7f), contentColor = Wmv.text,
            focusedContainerColor = Wmv.navy2, focusedContentColor = Wmv.text,
            pressedContainerColor = Wmv.navy2, pressedContentColor = Wmv.text,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(2.dp, if (opened) Wmv.cyan else Color.Transparent)),
            focusedBorder = Border(BorderStroke(3.dp, Color.White)),
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.015f),
    ) { content() }
}

@Composable
private fun ResultCard(
    t: Title, lib: List<LibItem>, state: UiState,
    onOpen: (Title, Provider) -> Unit, onOpenLib: (LibItem) -> Unit, onEpisodes: (Title) -> Unit,
    first: FocusRequester?, opened: Boolean,
    onOpenCard: () -> Unit, onCardFocus: () -> Unit,
    refocus: Boolean, onRefocused: () -> Unit,
) {
    val own = remember { FocusRequester() }
    val card = first ?: own
    val firstChip = remember { FocusRequester() }
    val badgeFocus = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    val groups = Kind.entries.filter { t.providers[it].orEmpty().isNotEmpty() }
    val hasOffers = lib.isNotEmpty() || groups.isNotEmpty()
    val hasEpisodes = t.isShow && t.imdbId != null
    val hasChoice = hasOffers || hasEpisodes
    CardSurface(
        onClick = { if (hasChoice) onOpenCard() },
        modifier = Modifier
            .focusRequester(card)
            .focusProperties { canFocus = !opened }
            .onFocusChanged { focused = it.isFocused; if (it.isFocused) onCardFocus() },
        opened = opened,
    ) {
        Row(Modifier.fillMaxWidth().padding(14.dp)) {
            if (t.poster != null) {
                AsyncImage(t.poster, null, Modifier.width(100.dp).height(150.dp).clip(RoundedCornerShape(12.dp)).background(Wmv.navy3, RoundedCornerShape(12.dp)))
            } else {
                Spacer(Modifier.width(100.dp).height(150.dp).background(Wmv.navy3, RoundedCornerShape(12.dp)))
            }
            Spacer(Modifier.width(18.dp))
            Column(Modifier.weight(1f)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                t.title + if (t.year.isNotEmpty()) " (${t.year})" else "",
                                Modifier.weight(1f, fill = false),
                                fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Wmv.text,
                            )
                            val hint = when {
                                opened -> tr("Back – return to the list")
                                focused && hasChoice -> if (!hasOffers && hasEpisodes) tr("OK – episode ratings") else tr("OK – choose a service")
                                else -> null
                            }
                            if (hint != null) {
                                Spacer(Modifier.width(14.dp))
                                Text(hint, fontSize = 13.sp, color = if (opened) Wmv.cyan else Wmv.text)
                            }
                        }
                        val meta = (if (t.isShow) tr("Series") else tr("Movie")) +
                            (t.originalTitle?.takeIf { it != t.title }?.let { " · $it" } ?: "")
                        Text(meta, fontSize = 13.sp, color = Wmv.muted)
                    }
                    if ((t.imdb ?: 0.0) > 0.0 || hasEpisodes) {
                        Spacer(Modifier.width(12.dp))
                        val badgeMod = when {
                            !hasOffers && hasEpisodes -> Modifier.focusRequester(firstChip)
                            hasEpisodes -> Modifier.focusRequester(badgeFocus).focusProperties { down = firstChip }
                            else -> Modifier
                        }
                        TvImdbBadge(t, opened, badgeMod, onEpisodes)
                    }
                }
                Spacer(Modifier.height(8.dp))
                if (lib.isNotEmpty()) LibRow(lib, state, onOpenLib, opened, firstChip, if (hasEpisodes) badgeFocus else null)
                if (!hasOffers) Text(tr("Not on VOD services in the chosen region."), fontSize = 14.sp, color = Wmv.muted)
                for (k in groups) {
                    Row(Modifier.padding(vertical = 3.dp)) {
                        // Napisy w stałej kolumnie, pastylki zawijają się tylko po prawej.
                        Text(k.label, Modifier.width(120.dp).padding(top = 8.dp), fontSize = 13.sp, color = Wmv.muted)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            for (p in t.providers[k].orEmpty()) {
                                val isFirstRow = lib.isEmpty() && k == groups.first()
                                val isFirst = isFirstRow && p == t.providers[k]?.first()
                                val mod = (if (isFirst) Modifier.focusRequester(firstChip) else Modifier)
                                    .then(if (isFirstRow && hasEpisodes) Modifier.focusProperties { up = badgeFocus } else Modifier)
                                ProviderChip(p, state, opened, mod) { onOpen(t, p) }
                            }
                        }
                    }
                }
                if (t.overviewText.isNotEmpty()) {
                    Spacer(Modifier.height(8.dp))
                    Text(t.overviewText, fontSize = 13.sp, color = Wmv.muted, maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
    // Po otwarciu karty pilot trafia na pierwszy serwis; „Wstecz” wraca na całą kartę.
    LaunchedEffect(opened) { if (opened) runCatching { firstChip.requestFocus() } }
    LaunchedEffect(refocus) { if (refocus) { runCatching { card.requestFocus() }; onRefocused() } }
}

@Composable
private fun ProviderChip(p: Provider, state: UiState, enabled: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val service = p.serviceId?.let { id -> state.services.firstOrNull { it.id == id } }
    val mine = service != null && service.id in state.mine
    val installed = service != null && service.id in state.installed
    val brand = service?.let { Color(it.argb) } ?: Wmv.navy3
    Surface(
        onClick = onClick,
        modifier = modifier.focusProperties { canFocus = enabled },
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(50)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (mine) brand else Wmv.navy3.copy(alpha = .6f),
            contentColor = if (service == null) Wmv.muted else Wmv.text,
            focusedContainerColor = if (mine) brand else Wmv.navy3,
            focusedContentColor = Color.White,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, if (mine) Color.Transparent else Color.White.copy(alpha = .12f))),
            focusedBorder = Border(BorderStroke(3.dp, Color.White)),
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.08f),
    ) {
        Row(Modifier.padding(start = 5.dp, end = 14.dp, top = 5.dp, bottom = 5.dp), verticalAlignment = Alignment.CenterVertically) {
            val icon = JustWatch.imageUrl(p.iconPath, "s100", "png")
            if (icon != null) AsyncImage(icon, null, Modifier.size(24.dp).clip(RoundedCornerShape(8.dp)))
            else Spacer(Modifier.size(24.dp))
            Spacer(Modifier.width(8.dp))
            Text(service?.name ?: p.name, fontSize = 14.sp, fontWeight = if (mine) FontWeight.Bold else FontWeight.Medium)
            p.quality?.let {
                Spacer(Modifier.width(6.dp))
                Text(it, fontSize = 11.sp, color = Wmv.text.copy(alpha = .75f))
            }
            if (service != null && !installed) {
                Spacer(Modifier.width(6.dp))
                Text(tr("· no app"), fontSize = 11.sp, color = Wmv.text.copy(alpha = .6f))
            }
        }
    }
}

/** Plex/Jellyfin: „Twój serwer” – pastylka otwiera pozycję we wbudowanej przeglądarce, zalogowaną. */
@Composable
private fun LibRow(
    lib: List<LibItem>,
    state: UiState,
    onOpenLib: (LibItem) -> Unit,
    enabled: Boolean,
    first: FocusRequester? = null,
    upTo: FocusRequester? = null,
) {
    Row(Modifier.padding(vertical = 3.dp)) {
        Text(tr("Your server"), Modifier.width(120.dp).padding(top = 8.dp), fontSize = 13.sp, color = Wmv.text, fontWeight = FontWeight.Bold)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (x in lib) {
                val service = state.services.firstOrNull { it.id == x.serviceId }
                val brand = service?.let { Color(it.argb) } ?: Wmv.violet
                Surface(
                    onClick = { onOpenLib(x) },
                    modifier = (if (first != null && x === lib.first()) Modifier.focusRequester(first) else Modifier)
                        .focusProperties {
                            canFocus = enabled
                            if (upTo != null) up = upTo
                        },
                    shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(50)),
                    colors = ClickableSurfaceDefaults.colors(containerColor = brand, contentColor = Color.White, focusedContainerColor = brand, focusedContentColor = Color.White),
                    border = ClickableSurfaceDefaults.border(focusedBorder = Border(BorderStroke(3.dp, Color.White))),
                    scale = ClickableSurfaceDefaults.scale(focusedScale = 1.08f),
                ) {
                    Row(Modifier.padding(start = 5.dp, end = 14.dp, top = 5.dp, bottom = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                        val logo = state.logos[x.serviceId] ?: service?.logoUrl
                        if (logo != null) AsyncImage(logo, null, Modifier.size(24.dp)) else Spacer(Modifier.size(24.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(service?.name ?: x.serviceId, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

/** Pozycja tylko z Plex/Jellyfin: jeden serwer, więc OK od razu ją otwiera. */
@Composable
private fun LibCard(x: LibItem, state: UiState, onOpenLib: (LibItem) -> Unit, first: FocusRequester?, onFocus: () -> Unit) {
    CardSurface(
        onClick = { onOpenLib(x) },
        modifier = (if (first != null) Modifier.focusRequester(first) else Modifier).onFocusChanged { if (it.isFocused) onFocus() },
        opened = false,
    ) {
        Row(Modifier.fillMaxWidth().padding(14.dp)) {
            if (x.poster != null) AsyncImage(x.poster, null, Modifier.width(100.dp).height(150.dp).clip(RoundedCornerShape(12.dp)).background(Wmv.navy3, RoundedCornerShape(12.dp)))
            else Spacer(Modifier.width(100.dp).height(150.dp).background(Wmv.navy3, RoundedCornerShape(12.dp)))
            Spacer(Modifier.width(18.dp))
            Column(Modifier.weight(1f)) {
                Text(x.title + (x.year?.let { " ($it)" } ?: ""), fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
                Text(if (x.isShow) tr("Series") else tr("Movie"), fontSize = 13.sp, color = Wmv.muted)
                Spacer(Modifier.height(8.dp))
                LibRow(listOf(x), state, onOpenLib, enabled = false)
            }
        }
    }
}
