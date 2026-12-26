// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import app.watchmevod.core.I18n
import app.watchmevod.core.tr
import androidx.compose.animation.core.animate
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.watchmevod.core.TonightState
import app.watchmevod.core.UiState
import app.watchmevod.core.data.JustWatch
import app.watchmevod.core.data.Title
import app.watchmevod.core.data.Tonight
import app.watchmevod.core.data.TonightCard
import app.watchmevod.core.data.TonightFilter
import coil3.compose.AsyncImage
import kotlin.math.abs
import kotlin.math.roundToInt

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
    /** Klucz pary (te same tytuły i kryteria co obecna talia = „Pokaż inne propozycje”). */
    val pairKey: (Title?, Title?, TonightFilter) -> String? = { _, _, _ -> null },
    val episodes: (Title) -> Unit = {},
)

@Composable
fun TonightScreen(state: UiState, padding: PaddingValues, a: TonightActions) {
    val t = state.tonight
    val list = rememberLazyListState()
    LazyColumn(
        state = list,
        modifier = Modifier.fillMaxSize(),
        contentPadding = padding,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { Brand(Modifier.padding(top = 8.dp)) }
        item {
            Column {
                Gap(4)
                Text(tr("Tonight"), style = TextStyle(fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, brush = Wmv.grad))
                Gap(8)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Chip(tr("Random pick"), t.mode == "random") { a.mode("random") }
                    Chip(tr("For two"), t.mode == "pair") { a.mode("pair") }
                }
                Gap(4)
                Text(
                    if (t.mode == "random") tr("Draws from your platforms only. Pick what you feel like – or nothing, for a surprise.")
                    else tr("Each of you names a film you like – I’ll find similar ones on your platforms that should suit you both."),
                    fontSize = 14.sp, color = Wmv.muted,
                )
            }
        }
        if (t.mode == "pair") {
            item { PairInput(0, tr("Person 1"), t, a) }
            item { PairInput(1, tr("Person 2"), t, a) }
        }
        item { Criteria(t, a) }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Button(
                    onClick = if (t.mode == "random") a.draw else a.pair,
                    enabled = !t.loading,
                    colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet, contentColor = Color.White),
                ) {
                    Text(
                        when {
                            t.mode != "pair" -> if (t.deck.isEmpty()) tr("Draw") else tr("Draw again")
                            t.deck.isNotEmpty() && t.pairKey != null && t.pairKey == a.pairKey(t.picked[0], t.picked[1], t.filter) -> tr("Show other suggestions")
                            else -> tr("Find something for us")
                        },
                        fontWeight = FontWeight.Bold,
                    )
                }
                Spacer(Modifier.width(12.dp))
                if (t.loading) CircularProgressIndicator(Modifier.size(20.dp), color = Wmv.cyan, strokeWidth = 2.dp)
            }
            t.error?.let { Text(it, Modifier.padding(top = 6.dp), fontSize = 14.sp, color = Wmv.text) }
        }
        if (t.deck.isNotEmpty()) item(key = "deck") { Deck(state, t, a) }
    }
    // Po losowaniu przewiń do talii.
    LaunchedEffect(t.deck) {
        if (t.deck.isNotEmpty()) list.animateScrollToItem(list.layoutInfo.totalItemsCount - 1)
    }
}

@Composable
private fun Chip(label: String, on: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = on,
        onClick = onClick,
        label = { Text(label) },
        leadingIcon = if (on) ({ Icon(Icons.Filled.Check, null, Modifier.size(16.dp)) }) else null,
        colors = FilterChipDefaults.filterChipColors(
            selectedContainerColor = Wmv.violet, selectedLabelColor = Color.White,
            selectedLeadingIconColor = Color.White, labelColor = Wmv.text,
        ),
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Group(label: String, content: @Composable () -> Unit) {
    Column {
        Text(label, fontSize = 12.sp, color = Wmv.muted, fontWeight = FontWeight.SemiBold)
        // Jeden rząd przewijany w bok – kryteria nie zasłaniają przycisku „Losuj”.
        Row(
            Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) { content() }
    }
}

@Composable
private fun Criteria(t: TonightState, a: TonightActions) {
    val f = t.filter
    CardBox {
        Group(tr("Show")) {
            for ((code, label) in Tonight.TYPES) Chip(tr(label), f.type == code) { a.filter(f.copy(type = code)) }
        }
        if (t.mode == "random") {
            Group(tr("Genre")) {
                Chip(tr("Any genre"), f.genres.isEmpty()) { a.filter(f.copy(genres = emptySet())) }
                for ((code, label) in Tonight.GENRES) {
                    val on = code in f.genres
                    Chip(tr(label), on) { a.filter(f.copy(genres = if (on) f.genres - code else f.genres + code)) }
                }
            }
        }
        Group(tr("Released")) {
            for ((code, label) in Tonight.YEARS) Chip(tr(label), f.years == code) { a.filter(f.copy(years = code)) }
        }
        if (f.type == "MOVIE") {
            Group(tr("Length")) {
                for ((code, label) in Tonight.LENGTHS) Chip(tr(label), f.length == code) { a.filter(f.copy(length = code)) }
            }
        }
        Group(tr("Offers")) {
            Chip(tr("Subscription only"), f.subscriptionOnly) { a.filter(f.copy(subscriptionOnly = true)) }
            Chip(tr("Also rent or buy"), !f.subscriptionOnly) { a.filter(f.copy(subscriptionOnly = false)) }
        }
        // Tylko w polskim interfejsie (język aplikacji polski albo systemowy = polski).
        if (I18n.lang == "pl") {
            Group(tr("Origin")) {
                Chip(tr("Any country"), !f.polish) { a.filter(f.copy(polish = false)) }
                Chip(tr("Polish only"), f.polish) { a.filter(f.copy(polish = true)) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PairInput(slot: Int, label: String, t: TonightState, a: TonightActions) {
    val keyboard = LocalSoftwareKeyboardController.current
    val picked = t.picked[slot]
    CardBox {
        Text(label, fontSize = 12.sp, color = Wmv.muted, fontWeight = FontWeight.SemiBold)
        if (picked != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (picked.poster != null) AsyncImage(picked.poster, null, Modifier.width(40.dp).height(60.dp).clip(RoundedCornerShape(6.dp)), contentScale = ContentScale.Crop)
                Spacer(Modifier.width(12.dp))
                Text(
                    picked.title + (if (picked.year.isNotEmpty()) " (${picked.year})" else ""),
                    Modifier.weight(1f), fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Wmv.text,
                )
                TextButton(onClick = { a.pick(slot, null) }) { Text(tr("Change"), color = Wmv.cyan) }
            }
        } else {
            OutlinedTextField(
                value = t.query[slot],
                onValueChange = { a.query(slot, it) },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                textStyle = TextStyle(fontSize = 16.sp, color = Wmv.text),
                placeholder = { Text(tr("A film this person likes"), color = Wmv.muted) },
                shape = RoundedCornerShape(50),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3,
                    focusedContainerColor = Wmv.navy3.copy(alpha = .7f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .5f),
                    cursorColor = Wmv.cyan,
                ),
                trailingIcon = { TextButton(onClick = { keyboard?.hide(); a.suggest(slot) }) { Text(tr("Find"), color = Wmv.cyan) } },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { keyboard?.hide(); a.suggest(slot) }),
            )
            if (t.suggesting == slot) Text(tr("Looking…"), fontSize = 13.sp, color = Wmv.muted)
            for (x in t.suggestions[slot]) {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { a.pick(slot, x) }.padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (x.poster != null) AsyncImage(x.poster, null, Modifier.width(34.dp).height(51.dp).clip(RoundedCornerShape(5.dp)), contentScale = ContentScale.Crop)
                    else Spacer(Modifier.width(34.dp).height(51.dp).background(Wmv.navy3, RoundedCornerShape(5.dp)))
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(x.title, fontSize = 15.sp, color = Wmv.text, fontWeight = FontWeight.SemiBold)
                        Text(listOfNotNull(x.year.ifEmpty { null }, if (x.isShow) tr("Series") else tr("Movie")).joinToString(" · "), fontSize = 12.sp, color = Wmv.muted)
                    }
                }
            }
        }
    }
}

/**
 * Talia kart: na wierzchu pełna karta (stuknięcie – oglądaj), pod nią kolejne wystają w prawo.
 * Przeciągnięcie karty w lewo pokazuje następną, w prawo – poprzednią (są też przyciski).
 */
@Composable
private fun Deck(state: UiState, t: TonightState, a: TonightActions) {
    val i = t.index.coerceIn(0, t.deck.size - 1)
    // Przesunięcie górnej karty w px: za palcem na żywo, po puszczeniu animowane (odjazd albo powrót).
    // Pamiętamy, której karty dotyczy (dragFor): po zmianie karty to samo przerysowanie bierze już 0,
    // bez czekania na LaunchedEffect – inaczej przez klatkę-dwie talia była rysowana ze starym
    // przesunięciem i mignęła inna karta.
    var rawDragX by remember { mutableFloatStateOf(0f) }
    var dragFor by remember { mutableStateOf(-1 to emptyList<TonightCard>()) }
    val dragX = if (dragFor.first == i && dragFor.second === t.deck) rawDragX else 0f
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    LaunchedEffect(i, t.deck) { rawDragX = 0f; dragFor = i to t.deck }
    Column {
        BoxWithConstraints(Modifier.fillMaxWidth().height(380.dp)) {
            val peek = 14.dp
            val behindCount = minOf(3, t.deck.size - 1 - i)
            val cardWidth = maxWidth - peek * 3
            val widthPx = with(density) { cardWidth.toPx() }
            // W lewo: górna karta odjeżdża, karty spod spodu wysuwają się o krok do przodu (następna).
            // W prawo (cofanie): poprzednia karta wjeżdża z lewej NA wierzch, a obecna chowa się
            // o krok w głąb talii – odwrotny ruch, żeby było widać, że wracamy.
            val back = dragX > 0f && i > 0
            // Na pierwszej karcie nie ma dokąd wracać: karta stawia opór (gumka) i wraca na miejsce.
            val shown = if (dragX > 0f && i == 0) (dragX * .25f).coerceAtMost(widthPx * .08f) else dragX
            val p = if (back) (dragX / widthPx).coerceIn(0f, 1f) else 0f
            for (k in behindCount downTo 1) {
                val card = t.deck[i + k]
                val step = if (back) k + p else k - (-shown / widthPx).coerceIn(0f, 1f)
                Box(
                    Modifier
                        .offset { IntOffset(with(density) { (peek * step).roundToPx() }, 0) }
                        .scale(1f - step * .04f)
                        .alpha((1f - step * .2f).coerceAtLeast(0f))
                        .width(cardWidth).height(360.dp)
                        .clip(RoundedCornerShape(22.dp))
                        .background(Wmv.navy2),
                ) {
                    CardBody(state, card, Modifier.fillMaxSize())
                }
            }
            val top = t.deck[i]
            Box(
                Modifier
                    .offset {
                        if (back) IntOffset(with(density) { (peek * p).roundToPx() }, 0)
                        else IntOffset(shown.roundToInt(), 0)
                    }
                    .graphicsLayer {
                        if (back) { scaleX = 1f - p * .04f; scaleY = scaleX; alpha = 1f - p * .2f }
                        else rotationZ = shown / widthPx * 8f
                    }
                    .width(cardWidth).height(360.dp)
                    .clip(RoundedCornerShape(22.dp))
                    .background(Wmv.navy2)
                    .border(1.dp, Color.White.copy(alpha = .08f), RoundedCornerShape(22.dp))
                    .clickable { a.open(top) }
                    .draggable(
                        orientation = Orientation.Horizontal,
                        state = rememberDraggableState { d ->
                            if (dragFor.first != i || dragFor.second !== t.deck) { dragFor = i to t.deck; rawDragX = 0f }
                            rawDragX += d
                        },
                        onDragStopped = { velocity ->
                            // Daleko albo szybkim ruchem: z prawej do lewej – następna karta,
                            // z lewej do prawej – poprzednia. Na końcu talii karta wraca na miejsce.
                            val away = abs(dragX) > widthPx * .3f || abs(velocity) > 1200f
                            val dir = if ((if (abs(velocity) > 1200f) velocity else dragX) > 0) 1f else -1f
                            val to = if (dir < 0) i + 1 else i - 1
                            if (away && to in t.deck.indices) {
                                haptics.performHapticFeedback(HapticFeedbackType.GestureEnd)
                                // Wstecz: poprzednia dojeżdża dokładnie na miejsce wierzchniej, bez przeskoku.
                                animate(rawDragX, if (dir > 0) widthPx else -widthPx * 1.3f) { v, _ -> rawDragX = v }
                                a.index(to)
                            } else {
                                animate(rawDragX, 0f) { v, _ -> rawDragX = v }
                            }
                        },
                    ),
            ) {
                CardBody(state, top, Modifier.fillMaxSize(), a.episodes)
            }
            if (back) {
                // Poprzednia karta: wjeżdża z lewej za palcem, lekko przechylona, z etykietą „‹ Poprzednia”.
                val x = dragX - widthPx
                Box(
                    Modifier
                        .offset { IntOffset(x.roundToInt(), 0) }
                        .graphicsLayer { rotationZ = x / widthPx * 8f }
                        .width(cardWidth).height(360.dp)
                        .clip(RoundedCornerShape(22.dp))
                        .background(Wmv.navy2)
                        .border(1.dp, Color.White.copy(alpha = .08f), RoundedCornerShape(22.dp)),
                ) {
                    CardBody(state, t.deck[i - 1], Modifier.fillMaxSize())
                    Text(
                        "‹ " + tr("Previous"),
                        Modifier
                            .align(Alignment.CenterEnd)
                            .alpha((1f - p).coerceIn(0f, 1f) * .5f + .5f)
                            .padding(end = 10.dp)
                            .clip(RoundedCornerShape(50))
                            .background(Color.Black.copy(alpha = .6f))
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color.White,
                    )
                }
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(onClick = { a.index(i - 1) }, enabled = i > 0) { Text(tr("Previous")) }
            Text("${i + 1} / ${t.deck.size}", Modifier.weight(1f), color = Wmv.muted, fontSize = 14.sp, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            OutlinedButton(onClick = { a.index(i + 1) }, enabled = i + 1 < t.deck.size) { Text(tr("Next")) }
        }
        Text(tr("Swipe left for the next card, right for the previous one; tap it to watch."), Modifier.padding(top = 4.dp), fontSize = 12.sp, color = Wmv.muted)
    }
}

@Composable
private fun CardBody(state: UiState, card: TonightCard, modifier: Modifier, onEpisodes: ((Title) -> Unit)? = null) {
    val x = card.title
    Column(modifier.padding(14.dp)) {
        // IntrinsicSize.Min: bez tego kolumna z wagą rozciągała wiersz na całą kartę i opis wypadał poza nią.
        Row(Modifier.height(IntrinsicSize.Min)) {
            if (x.poster != null) AsyncImage(x.poster, null, Modifier.width(120.dp).height(180.dp).clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Crop)
            else Spacer(Modifier.width(120.dp).height(180.dp).background(Wmv.navy3, RoundedCornerShape(12.dp)))
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        if (card.both) {
                            Text(
                                tr("Suits you both"),
                                Modifier.background(Wmv.violet, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp),
                                fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color.White,
                            )
                            Gap(6)
                        }
                        Text(x.title, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, color = Wmv.text, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    }
                    if ((x.imdb ?: 0.0) > 0.0 || (x.isShow && x.imdbId != null)) {
                        Spacer(Modifier.width(8.dp))
                        ImdbBadge(x, onEpisodes)
                    }
                }
                Gap(4)
                Text(meta(x), fontSize = 13.sp, color = Wmv.muted)
                Spacer(Modifier.weight(1f))
                card.offer?.let { p ->
                    val service = p.serviceId?.let { id -> state.services.firstOrNull { it.id == id } }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val icon = JustWatch.imageUrl(p.iconPath, "s100", "png")
                        if (icon != null) AsyncImage(icon, null, Modifier.size(26.dp).clip(RoundedCornerShape(6.dp)))
                        Spacer(Modifier.width(8.dp))
                        Text(service?.name ?: p.name, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
                    }
                }
            }
        }
        if (x.overviewText.isNotBlank()) {
            Gap(10)
            Text(
                x.overviewText, Modifier.weight(1f, fill = false), fontSize = 14.sp, lineHeight = 19.sp,
                color = Wmv.text.copy(alpha = .85f), maxLines = 8, overflow = TextOverflow.Ellipsis,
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
