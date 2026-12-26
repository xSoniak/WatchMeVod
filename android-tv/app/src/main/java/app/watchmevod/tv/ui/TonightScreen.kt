// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import app.watchmevod.core.I18n
import app.watchmevod.core.tr
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import app.watchmevod.core.Screen
import app.watchmevod.core.TonightState
import app.watchmevod.core.UiState
import app.watchmevod.core.data.JustWatch
import app.watchmevod.core.data.Title
import app.watchmevod.core.data.Tonight
import app.watchmevod.core.data.TonightCard
import app.watchmevod.core.data.TonightFilter
import coil3.compose.AsyncImage
import androidx.compose.ui.draw.clip

/** Akcje zakładki „Na wieczór” (z AppState). */
class TonightActions(
    val mode: (String) -> Unit,
    val filter: (TonightFilter) -> Unit,
    val draw: () -> Unit,
    val query: (Int, String) -> Unit,
    val suggest: (Int) -> Unit,
    val pick: (Int, Title?) -> Unit,
    val pair: () -> Unit,
    val index: (Int) -> Unit,
    val open: (TonightCard) -> Unit,
    val pairKey: (Title?, Title?, TonightFilter) -> String? = { _, _, _ -> null },
    val episodes: (Title) -> Unit = {},
)

@Composable
fun TonightScreen(state: UiState, a: TonightActions, onNav: (Screen) -> Unit) {
    val t = state.tonight
    val topCard = remember { FocusRequester() }
    val fields = remember { listOf(FocusRequester(), FocusRequester()) }
    val findBtn = remember { FocusRequester() }
    // Po wyborze tytułu znika element z fokusem – przenieś go dalej (pole osoby 2 albo „Znajdź”).
    var focusNext by remember { androidx.compose.runtime.mutableStateOf<FocusRequester?>(null) }
    val pick: (Int, Title?) -> Unit = { slot, x ->
        a.pick(slot, x)
        focusNext = when {
            x == null -> fields[slot]
            slot == 0 && t.picked[1] == null -> fields[1]
            else -> findBtn
        }
    }
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    LazyColumn(
        state = list,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 48.dp, end = 48.dp, top = 24.dp, bottom = 40.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item { TopBar(Screen.TONIGHT, onNav) }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(tr("Tonight"), style = TextStyle(fontSize = 34.sp, fontWeight = FontWeight.ExtraBold, brush = Wmv.grad))
                Spacer(Modifier.width(28.dp))
                Pill(tr("Random pick"), { a.mode("random") }, active = t.mode == "random")
                Spacer(Modifier.width(10.dp))
                Pill(tr("For two"), { a.mode("pair") }, active = t.mode == "pair")
            }
            Text(
                if (t.mode == "random") tr("Draws from your platforms only. Pick what you feel like – or nothing, for a surprise.")
                else tr("Each of you names a film you like – I’ll find similar ones on your platforms that should suit you both."),
                Modifier.padding(top = 6.dp), fontSize = 15.sp, color = Wmv.muted,
            )
        }
        item { Criteria(t, a) }
        if (t.mode == "pair") {
            item { PairInput(0, tr("Person 1"), t, a, pick, fields[0]) }
            item { PairInput(1, tr("Person 2"), t, a, pick, fields[1]) }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (t.mode == "random") Pill(if (t.deck.isEmpty()) tr("Draw") else tr("Draw again"), a.draw, active = true)
                else Pill(
                    if (t.deck.isNotEmpty() && t.pairKey != null && t.pairKey == a.pairKey(t.picked[0], t.picked[1], t.filter)) tr("Show other suggestions")
                    else tr("Find something for us"),
                    a.pair, Modifier.focusRequester(findBtn), active = true,
                )
                Spacer(Modifier.width(16.dp))
                when {
                    t.loading -> Text(tr("Looking…"), fontSize = 15.sp, color = Wmv.muted)
                    t.error != null -> Text(t.error!!, fontSize = 15.sp, color = Wmv.text)
                }
            }
        }
        if (t.deck.isNotEmpty()) item { Deck(state, t, a, topCard) }
    }
    LaunchedEffect(focusNext) {
        val f = focusNext ?: return@LaunchedEffect
        kotlinx.coroutines.delay(50)
        runCatching { f.requestFocus() }
        focusNext = null
    }
    // Po losowaniu talia jest pod kryteriami – przewiń do niej i daj jej fokus pilota.
    LaunchedEffect(t.deck) {
        if (t.deck.isEmpty()) return@LaunchedEffect
        list.animateScrollToItem(if (t.mode == "pair") 6 else 4)
        runCatching { topCard.requestFocus() }
    }
}

@Composable
private fun Criteria(t: TonightState, a: TonightActions) {
    val f = t.filter
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row2(tr("Show")) {
            for ((code, label) in Tonight.TYPES) Pill(tr(label), { a.filter(f.copy(type = code)) }, active = f.type == code)
        }
        if (t.mode == "random") {
            Row2(tr("Genre")) {
                Pill(tr("Any genre"), { a.filter(f.copy(genres = emptySet())) }, active = f.genres.isEmpty())
                for ((code, label) in Tonight.GENRES) {
                    val on = code in f.genres
                    Pill((if (on) "✓ " else "") + tr(label), { a.filter(f.copy(genres = if (on) f.genres - code else f.genres + code)) }, active = on)
                }
            }
        }
        Row2(tr("Released")) {
            for ((code, label) in Tonight.YEARS) Pill(tr(label), { a.filter(f.copy(years = code)) }, active = f.years == code)
        }
        if (f.type == "MOVIE") {
            Row2(tr("Length")) {
                for ((code, label) in Tonight.LENGTHS) Pill(tr(label), { a.filter(f.copy(length = code)) }, active = f.length == code)
            }
        }
        Row2(tr("Offers")) {
            Pill(tr("Subscription only"), { a.filter(f.copy(subscriptionOnly = true)) }, active = f.subscriptionOnly)
            Pill(tr("Also rent or buy"), { a.filter(f.copy(subscriptionOnly = false)) }, active = !f.subscriptionOnly)
        }
        // Tylko w polskim interfejsie (język aplikacji polski albo systemowy = polski).
        if (I18n.lang == "pl") {
            Row2(tr("Origin")) {
                Pill(tr("Any country"), { a.filter(f.copy(polish = false)) }, active = !f.polish)
                Pill(tr("Polish only"), { a.filter(f.copy(polish = true)) }, active = f.polish)
            }
        }
    }
}

@Composable
private fun Row2(label: String, content: @Composable () -> Unit) {
    Row {
        Text(label, Modifier.width(130.dp).padding(top = 9.dp), fontSize = 14.sp, color = Wmv.muted)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { content() }
    }
}

@Composable
private fun PairInput(slot: Int, label: String, t: TonightState, a: TonightActions, pick: (Int, Title?) -> Unit, field: FocusRequester) {
    val keyboard = LocalSoftwareKeyboardController.current
    val picked = t.picked[slot]
    Row {
        Text(label, Modifier.width(130.dp).padding(top = 14.dp), fontSize = 14.sp, color = Wmv.muted)
        Column(Modifier.weight(1f)) {
            if (picked != null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (picked.poster != null) AsyncImage(picked.poster, null, Modifier.width(40.dp).height(60.dp).clip(RoundedCornerShape(6.dp)).background(Wmv.navy3, RoundedCornerShape(6.dp)))
                    Spacer(Modifier.width(12.dp))
                    Text(picked.title + (if (picked.year.isNotEmpty()) " (${picked.year})" else ""), fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
                    Spacer(Modifier.width(16.dp))
                    Pill(tr("Change"), { pick(slot, null) })
                }
            } else {
                Row(Modifier.widthIn(max = 760.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = t.query[slot],
                        onValueChange = { a.query(slot, it) },
                        modifier = Modifier.weight(1f).focusRequester(field).tvTextField(),
                        singleLine = true,
                        textStyle = TextStyle(fontSize = 17.sp, color = Wmv.text),
                        placeholder = { androidx.compose.material3.Text(tr("A film this person likes"), fontSize = 17.sp, color = Wmv.muted) },
                        shape = RoundedCornerShape(50),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3,
                            focusedContainerColor = Wmv.navy3.copy(alpha = .7f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .5f),
                            cursorColor = Wmv.cyan, focusedTextColor = Wmv.text, unfocusedTextColor = Wmv.text,
                        ),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(onSearch = { keyboard?.hide(); a.suggest(slot) }),
                    )
                    Spacer(Modifier.width(12.dp))
                    Pill(tr("Find"), { keyboard?.hide(); a.suggest(slot) })
                }
                if (t.suggesting == slot) Text(tr("Looking…"), Modifier.padding(top = 6.dp), fontSize = 14.sp, color = Wmv.muted)
                val list = t.suggestions[slot]
                if (list.isNotEmpty()) {
                    FlowRow(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (x in list) {
                            val kind = if (x.isShow) tr("Series") else tr("Movie")
                            Pill(x.title + (if (x.year.isNotEmpty()) " (${x.year})" else "") + " · " + kind, { pick(slot, x) })
                        }
                    }
                }
            }
        }
    }
}

/**
 * Talia: karta na wierzchu (pilot: OK – oglądaj, w prawo – następna, w lewo – poprzednia),
 * za nią kolejne karty wysunięte w prawo, coraz mniejsze i ciemniejsze.
 */
@Composable
private fun Deck(state: UiState, t: TonightState, a: TonightActions, topCard: FocusRequester) {
    val i = t.index.coerceIn(0, t.deck.size - 1)
    Column {
        Box(Modifier.fillMaxWidth().height(330.dp).padding(top = 8.dp)) {
            // Karty pod spodem (od najdalszej), wystają w prawo.
            val behind = (i + 1 until minOf(t.deck.size, i + 5)).toList().asReversed()
            for (j in behind) {
                val k = j - i
                Box(
                    Modifier
                        .offset(x = (560 + k * 70).dp, y = (k * 10).dp)
                        .alpha(1f - k * .18f)
                        .width(200.dp).height(300.dp - (k * 20).dp)
                        .background(Wmv.navy2, RoundedCornerShape(18.dp)),
                ) {
                    val p = t.deck[j].title.poster
                    if (p != null) AsyncImage(p, null, Modifier.fillMaxSize().padding(6.dp).clip(RoundedCornerShape(14.dp)).background(Wmv.navy3, RoundedCornerShape(14.dp)))
                }
            }
            val cur = t.deck.getOrNull(i)
            AnimatedContent(
                targetState = cur to i,
                transitionSpec = {
                    val forward = targetState.second > initialState.second
                    (slideInHorizontally { w -> if (forward) w / 3 else -w / 3 } + fadeIn()) togetherWith
                        (slideOutHorizontally { w -> if (forward) -w / 3 else w / 3 } + fadeOut())
                },
                label = "deck",
            ) { (card, idx) ->
                if (card != null) TopCard(state, card, idx, t.deck.size, a, if (idx == i) topCard else remember { FocusRequester() })
            }
        }
        val topTitle = t.deck.getOrNull(i)?.title
        val hasEp = topTitle != null && topTitle.isShow && topTitle.imdbId != null
        Text(
            "${i + 1} / ${t.deck.size}  ·  " + if (hasEp) tr("OK – watch · ↑ episodes · ← → other cards") else tr("OK – watch · → next · ← previous"),
            Modifier.padding(top = 6.dp), fontSize = 14.sp, color = Wmv.muted,
        )
    }
}

@Composable
private fun TopCard(state: UiState, card: TonightCard, idx: Int, size: Int, a: TonightActions, focus: FocusRequester) {
    val x = card.title
    val hasEpisodes = x.isShow && x.imdbId != null
    val hasBadge = (x.imdb ?: 0.0) > 0.0 || hasEpisodes
    val badgeFocus = remember(x.id, idx) { FocusRequester() }
    var cardFocused by remember(x.id, idx) { androidx.compose.runtime.mutableStateOf(false) }
    val switchCard: (androidx.compose.ui.input.key.KeyEvent) -> Boolean = { e ->
        if (e.type != KeyEventType.KeyDown) false
        else when (e.key) {
            Key.DirectionRight -> { if (idx + 1 < size) a.index(idx + 1); true }
            Key.DirectionLeft -> { if (idx > 0) a.index(idx - 1); true }
            else -> false
        }
    }
    LaunchedEffect(idx) { runCatching { focus.requestFocus() } }
    // Zewnętrzny Box nie jest fokusowalny – karta i przycisk ocen odcinków są niezależnymi rodzeństwami,
    // więc strzałka ↑ przenosi fokus na złoty kafelek bez uruchamiania platformy. Skalowanie idzie na Box,
    // żeby kafelek ocen poruszał się razem z krawędzią podświetlonej karty.
    Box(Modifier.width(620.dp).height(300.dp).scale(if (cardFocused) 1.02f else 1f)) {
        Surface(
            onClick = { a.open(card) },
            modifier = Modifier
                .fillMaxSize()
                .focusRequester(focus)
                .focusProperties { if (hasEpisodes) up = badgeFocus }
                .onFocusChanged { cardFocused = it.isFocused }
                .onPreviewKeyEvent(switchCard),
            shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(20.dp)),
            colors = ClickableSurfaceDefaults.colors(
                containerColor = Wmv.navy2, contentColor = Wmv.text,
                focusedContainerColor = Wmv.navy2, focusedContentColor = Color.White,
            ),
            border = ClickableSurfaceDefaults.border(
                border = Border(BorderStroke(1.dp, Wmv.navy3)),
                focusedBorder = Border(BorderStroke(3.dp, Wmv.cyan)),
            ),
            scale = ClickableSurfaceDefaults.scale(focusedScale = 1f),
        ) {
            Row(Modifier.padding(14.dp)) {
                if (x.poster != null) AsyncImage(x.poster, null, Modifier.width(180.dp).height(272.dp).clip(RoundedCornerShape(14.dp)).background(Wmv.navy3, RoundedCornerShape(14.dp)))
                else Spacer(Modifier.width(180.dp).height(272.dp).background(Wmv.navy3, RoundedCornerShape(14.dp)))
                Spacer(Modifier.width(18.dp))
                Column(Modifier.weight(1f)) {
                    Column(Modifier.fillMaxWidth().padding(end = if (hasBadge) 96.dp else 0.dp)) {
                        if (card.both) {
                            Text(
                                tr("Suits you both"),
                                Modifier.background(Wmv.violet, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp),
                                fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White,
                            )
                            Spacer(Modifier.height(6.dp))
                        }
                        Text(x.title, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Text(meta(x), fontSize = 14.sp, color = Wmv.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Spacer(Modifier.height(8.dp))
                    Text(x.overviewText, fontSize = 15.sp, color = Wmv.text.copy(alpha = .85f), maxLines = 5, overflow = TextOverflow.Ellipsis)
                    Spacer(Modifier.weight(1f))
                    card.offer?.let { p ->
                        val service = p.serviceId?.let { id -> state.services.firstOrNull { it.id == id } }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val icon = JustWatch.imageUrl(p.iconPath, "s100", "png")
                            if (icon != null) AsyncImage(icon, null, Modifier.size(28.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(service?.name ?: p.name, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            p.quality?.let { Text("  $it", fontSize = 13.sp, color = Wmv.muted) }
                            if (service != null && service.id !in state.installed) Text("  " + tr("· no app"), fontSize = 13.sp, color = Wmv.muted)
                        }
                    }
                }
            }
        }
        if (hasBadge) {
            TvImdbBadge(
                t = x,
                opened = hasEpisodes,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(14.dp)
                    .then(
                        if (hasEpisodes) Modifier
                            .focusRequester(badgeFocus)
                            .focusProperties { down = focus }
                            .onPreviewKeyEvent(switchCard)
                        else Modifier,
                    ),
                onEpisodes = a.episodes,
            )
        }
    }
}

/** „2010 · Film · Komedia, Dramat · 1 h 58 min”. */
internal fun meta(x: Title): String {
    val genres = x.genres.mapNotNull { g -> Tonight.GENRES.firstOrNull { it.first == g }?.second?.let { tr(it) } }.take(3)
    val parts = listOfNotNull(
        x.year.ifEmpty { null },
        if (x.isShow) tr("Series") else tr("Movie"),
        genres.joinToString(", ").ifEmpty { null },
        x.runtime?.takeIf { !x.isShow }?.let { m -> if (m >= 60) "${m / 60} h ${m % 60} min" else "$m min" },
    )
    return parts.joinToString(" · ")
}
