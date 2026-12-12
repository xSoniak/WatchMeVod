// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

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
import androidx.compose.runtime.remember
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
import app.watchmevod.tv.UiState
import app.watchmevod.tv.data.JustWatch
import app.watchmevod.tv.data.Kind
import app.watchmevod.tv.data.Provider
import app.watchmevod.tv.data.Title
import coil3.compose.AsyncImage

@Composable
fun SearchScreen(
    state: UiState,
    results: List<Title>,
    onQuery: (String) -> Unit,
    onSearch: (String) -> Unit,
    onOnlyMine: (Boolean) -> Unit,
    onOpen: (Title, Provider) -> Unit,
    onBack: () -> Unit,
) {
    val s = state.search
    val field = remember { FocusRequester() }
    val firstChip = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val context = LocalContext.current
    val voiceIntent = remember {
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, state.settings?.language ?: "pl-PL")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Powiedz tytuł filmu lub serialu")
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
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Brand()
                Spacer(Modifier.weight(1f))
                Pill("Start", onBack, leading = { Icon(Icons.Filled.ArrowBack, null, Modifier.size(18.dp)) })
            }
        }
        item {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                if (!s.searched) {
                    Spacer(Modifier.height(48.dp))
                    Text("Gdzie obejrzę?", style = TextStyle(fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, brush = Wmv.grad))
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "Wpisz albo powiedz tytuł – pokażę, w których serwisach jest w abonamencie, do wypożyczenia lub kupienia.",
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
                        placeholder = { androidx.compose.material3.Text("Tytuł filmu lub serialu", fontSize = 18.sp, color = Wmv.muted) },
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
                    Pill("Szukaj", { keyboard?.hide(); onSearch(s.query) }, active = true)
                    if (canVoice) {
                        Spacer(Modifier.width(10.dp))
                        Pill("Powiedz", { voice.launch(voiceIntent) }, leading = { Icon(Icons.Filled.Mic, null, Modifier.size(18.dp)) })
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Pill(
                        if (s.onlyMine) "✓  Tylko moje platformy" else "Tylko moje platformy",
                        { onOnlyMine(!s.onlyMine) }, active = s.onlyMine,
                    )
                    Spacer(Modifier.width(18.dp))
                    val status = when {
                        s.loading -> "Szukam „${s.query}”…"
                        s.error != null -> s.error
                        s.searched -> "„${s.query}”: ${results.size} " + plural(results.size) +
                            (s.results.size - results.size).let { if (it > 0) " (ukryte: $it – nie ma ich w Twoich abonamentach)" else "" }
                        else -> ""
                    }
                    Text(status, fontSize = 15.sp, color = Wmv.muted)
                }
            }
        }
        itemsIndexed(results, key = { _, t -> t.id }) { i, t -> ResultCard(t, state, onOpen, if (i == 0) firstChip else null) }
        if (s.searched && results.isNotEmpty()) item {
            Text("Dane o filmach i dostępności: JustWatch. WatchMeVod nie jest powiązany z JustWatch ani z serwisami VOD.",
                fontSize = 13.sp, color = Wmv.muted)
        }
    }
    LaunchedEffect(Unit) { if (!s.searched) runCatching { field.requestFocus() } }
    // Po wyszukaniu pilot od razu trafia w pierwszą ofertę, a nie zostaje w polu tekstowym.
    LaunchedEffect(s.loading, results.firstOrNull()?.id) {
        if (!s.loading && results.isNotEmpty()) runCatching { firstChip.requestFocus() }
    }
}

private fun plural(n: Int) = when {
    n == 1 -> "wynik"
    n % 10 in 2..4 && n % 100 !in 12..14 -> "wyniki"
    else -> "wyników"
}

@Composable
private fun ResultCard(t: Title, state: UiState, onOpen: (Title, Provider) -> Unit, firstChip: FocusRequester?) {
    Row(
        Modifier
            .fillMaxWidth()
            .background(Wmv.navy2.copy(alpha = .7f), RoundedCornerShape(18.dp))
            .padding(14.dp),
    ) {
        if (t.poster != null) {
            AsyncImage(t.poster, null, Modifier.width(100.dp).height(150.dp).background(Wmv.navy3, RoundedCornerShape(12.dp)))
        } else {
            Spacer(Modifier.width(100.dp).height(150.dp).background(Wmv.navy3, RoundedCornerShape(12.dp)))
        }
        Spacer(Modifier.width(18.dp))
        Column(Modifier.weight(1f)) {
            Text(
                t.title + if (t.year.isNotEmpty()) " (${t.year})" else "",
                fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Wmv.text,
            )
            val meta = (if (t.isShow) "Serial" else "Film") +
                (t.originalTitle?.takeIf { it != t.title }?.let { " · $it" } ?: "")
            Text(meta, fontSize = 13.sp, color = Wmv.muted)
            Spacer(Modifier.height(8.dp))
            val groups = Kind.entries.filter { t.providers[it].orEmpty().isNotEmpty() }
            if (groups.isEmpty()) Text("Brak w serwisach VOD w wybranym regionie.", fontSize = 14.sp, color = Wmv.muted)
            for (k in groups) {
                Row(Modifier.padding(vertical = 3.dp)) {
                    // Napisy w stałej kolumnie, pastylki zawijają się tylko po prawej.
                    Text(k.label, Modifier.width(120.dp).padding(top = 8.dp), fontSize = 13.sp, color = Wmv.muted)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (p in t.providers[k].orEmpty()) {
                            val first = firstChip != null && k == groups.first() && p == t.providers[k]?.first()
                            ProviderChip(p, state, if (first) Modifier.focusRequester(firstChip!!) else Modifier) { onOpen(t, p) }
                        }
                    }
                }
            }
            if (t.overview.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Text(t.overview, fontSize = 13.sp, color = Wmv.muted, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun ProviderChip(p: Provider, state: UiState, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val service = p.serviceId?.let { id -> state.services.firstOrNull { it.id == id } }
    val mine = service != null && service.id in state.mine
    val installed = service != null && service.id in state.installed
    val brand = service?.let { Color(it.argb) } ?: Wmv.navy3
    Surface(
        onClick = onClick,
        modifier = modifier,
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
            if (icon != null) AsyncImage(icon, null, Modifier.size(24.dp).background(Color.Transparent, RoundedCornerShape(8.dp)))
            else Spacer(Modifier.size(24.dp))
            Spacer(Modifier.width(8.dp))
            Text(service?.name ?: p.name, fontSize = 14.sp, fontWeight = if (mine) FontWeight.Bold else FontWeight.Medium)
            p.quality?.let {
                Spacer(Modifier.width(6.dp))
                Text(it, fontSize = 11.sp, color = Wmv.text.copy(alpha = .75f))
            }
            if (service != null && !installed) {
                Spacer(Modifier.width(6.dp))
                Text("· brak aplikacji", fontSize = 11.sp, color = Wmv.text.copy(alpha = .6f))
            }
        }
    }
}
