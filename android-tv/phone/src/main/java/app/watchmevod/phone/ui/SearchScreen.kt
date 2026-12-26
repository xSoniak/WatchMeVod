// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.watchmevod.core.SearchView
import app.watchmevod.core.UiState
import app.watchmevod.core.data.LibItem
import app.watchmevod.core.data.JustWatch
import app.watchmevod.core.data.Kind
import app.watchmevod.core.data.Provider
import app.watchmevod.core.data.Title
import coil3.compose.AsyncImage

@Composable
fun SearchScreen(
    state: UiState,
    view: SearchView,
    libraryNote: String,
    padding: PaddingValues,
    onQuery: (String) -> Unit,
    onSearch: (String) -> Unit,
    onOnlyMine: (Boolean) -> Unit,
    onWithLibrary: (Boolean) -> Unit,
    onOpen: (Title, Provider) -> Unit,
    onOpenLib: (LibItem) -> Unit,
    onEpisodes: (Title) -> Unit,
    onCloseEpisodes: () -> Unit,
) {
    val s = state.search
    val field = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val go = { keyboard?.hide(); onSearch(s.query) }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = padding,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { Brand(Modifier.padding(top = 8.dp)) }
        if (!s.searched) item {
            Column {
                Gap(8)
                Text(tr("Where can I watch it?"), style = TextStyle(fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, brush = Wmv.grad))
                Gap(4)
                Text(
                    tr("Type a title – I’ll show which services have it in a subscription, to rent or to buy. You can also share a title from a service app to WatchMeVod."),
                    fontSize = 14.sp, color = Wmv.muted,
                )
            }
        }
        item {
            OutlinedTextField(
                value = s.query,
                onValueChange = onQuery,
                modifier = Modifier.fillMaxWidth().focusRequester(field),
                singleLine = true,
                textStyle = TextStyle(fontSize = 16.sp, color = Wmv.text),
                placeholder = { Text(tr("Movie or show title"), color = Wmv.muted) },
                leadingIcon = { Icon(Icons.Filled.Search, null, tint = Wmv.muted) },
                trailingIcon = {
                    if (s.query.isNotEmpty()) IconButton(onClick = { onQuery("") }) { Icon(Icons.Filled.Close, tr("Clear"), tint = Wmv.muted) }
                },
                shape = RoundedCornerShape(50),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3,
                    focusedContainerColor = Wmv.navy3.copy(alpha = .7f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .5f),
                    cursorColor = Wmv.cyan,
                ),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { go() }),
            )
        }
        item {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.Center) {
                Toggle(tr("Only my platforms"), s.onlyMine) { onOnlyMine(!s.onlyMine) }
                if (s.libraryAvailable || state.cloud?.library == true) Toggle(tr("Also on my Plex / Jellyfin"), s.withLibrary) { onWithLibrary(!s.withLibrary) }
                if (s.loading || s.libraryLoading) CircularProgressIndicator(Modifier.padding(top = 8.dp).size(18.dp), color = Wmv.cyan, strokeWidth = 2.dp)
            }
            val status = when {
                s.loading -> tr("Searching for “{q}”…", "q" to s.query)
                s.error != null -> s.error + libraryNote
                s.searched -> "“${s.query}”: " + trn(view.count, "{n} result", "{n} results") +
                    view.hidden.let { if (it > 0) tr(" (hidden: {n} – not in a subscription on your platforms)", "n" to it) else "" } + libraryNote
                else -> null
            }
            if (status != null) Text(status, fontSize = 13.sp, color = Wmv.muted)
        }
        items(view.libOnly, key = { "lib:" + it.serviceId + it.key }) { LibCard(it, state, onOpenLib) }
        items(view.rows, key = { it.first.id }) { (t, lib) -> ResultCard(t, lib, state, onOpen, onOpenLib, onEpisodes) }
        if (s.searched && view.rows.isNotEmpty()) item {
            Text(
                tr("Movie and availability data: JustWatch. WatchMeVod is not affiliated with JustWatch or with the VOD services."),
                fontSize = 12.sp, color = Wmv.muted,
            )
        }
    }
    // Pierwsze wejście w wyszukiwarkę: od razu klawiatura.
    LaunchedEffect(Unit) { if (!s.searched) runCatching { field.requestFocus(); keyboard?.show() } }
    state.episodes?.let { EpisodesDialog(it, onDismiss = onCloseEpisodes) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ResultCard(
    t: Title,
    lib: List<LibItem>,
    state: UiState,
    onOpen: (Title, Provider) -> Unit,
    onOpenLib: (LibItem) -> Unit,
    onEpisodes: (Title) -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Wmv.navy2.copy(alpha = .75f))
            .padding(12.dp),
    ) {
        Row {
            val poster = Modifier.width(72.dp).height(108.dp).clip(RoundedCornerShape(10.dp)).background(Wmv.navy3)
            if (t.poster != null) AsyncImage(t.poster, null, poster, contentScale = ContentScale.Crop) else Spacer(poster)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            t.title + if (t.year.isNotEmpty()) " (${t.year})" else "",
                            fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Wmv.text,
                        )
                        val meta = (if (t.isShow) tr("Series") else tr("Movie")) + (t.originalTitle?.takeIf { it != t.title }?.let { " · $it" } ?: "")
                        Text(meta, fontSize = 12.sp, color = Wmv.muted)
                    }
                    if ((t.imdb ?: 0.0) > 0.0 || (t.isShow && t.imdbId != null)) {
                        Spacer(Modifier.width(8.dp))
                        ImdbBadge(t, onEpisodes)
                    }
                }
                if (t.overviewText.isNotEmpty()) {
                    Gap(6)
                    Text(t.overviewText, fontSize = 12.sp, color = Wmv.muted, maxLines = 4, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        val groups = Kind.entries.filter { t.providers[it].orEmpty().isNotEmpty() }
        Gap(10)
        if (lib.isNotEmpty()) LibGroup(lib, state, onOpenLib)
        if (groups.isEmpty() && lib.isEmpty()) Text(tr("Not on VOD services in the chosen region."), fontSize = 13.sp, color = Wmv.muted)
        for (k in groups) {
            Text(k.label, Modifier.padding(top = 4.dp, bottom = 4.dp), fontSize = 12.sp, color = Wmv.muted, fontWeight = FontWeight.SemiBold)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (p in t.providers[k].orEmpty()) ProviderChip(p, state) { onOpen(t, p) }
            }
        }
    }
}

@Composable
private fun ProviderChip(p: Provider, state: UiState, onClick: () -> Unit) {
    val service = p.serviceId?.let { id -> state.services.firstOrNull { it.id == id } }
    val mine = service != null && service.id in state.mine
    val installed = service != null && service.id in state.installed
    val brand = service?.let { Color(it.argb) } ?: Wmv.navy3
    Row(
        Modifier
            .clip(RoundedCornerShape(50))
            .background(if (mine) brand else Wmv.navy3.copy(alpha = .6f))
            .border(1.dp, if (mine) Color.Transparent else Color.White.copy(alpha = .12f), RoundedCornerShape(50))
            .clickable(onClick = onClick)
            .padding(start = 5.dp, end = 12.dp, top = 5.dp, bottom = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val icon = JustWatch.imageUrl(p.iconPath, "s100", "png")
        if (icon != null) AsyncImage(icon, null, Modifier.size(22.dp).clip(RoundedCornerShape(7.dp))) else Spacer(Modifier.size(22.dp))
        Spacer(Modifier.width(7.dp))
        Text(
            service?.name ?: p.name, fontSize = 13.sp, color = if (service == null) Wmv.muted else Wmv.text,
            fontWeight = if (mine) FontWeight.Bold else FontWeight.Medium,
        )
        p.quality?.let {
            Spacer(Modifier.width(5.dp))
            Text(it, fontSize = 10.sp, color = Wmv.text.copy(alpha = .75f))
        }
        if (service != null && !installed) {
            Spacer(Modifier.width(5.dp))
            Text(tr("· no app"), fontSize = 10.sp, color = Wmv.text.copy(alpha = .6f))
        }
    }
}

@Composable
private fun Toggle(label: String, on: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = on,
        onClick = onClick,
        label = { Text(label) },
        leadingIcon = if (on) ({ Icon(Icons.Filled.Check, null, Modifier.size(16.dp)) }) else null,
        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Wmv.violet, selectedLabelColor = Color.White,
            selectedLeadingIconColor = Color.White, labelColor = Wmv.text),
    )
}

/** Plex/Jellyfin: „Twój serwer” – przycisk otwiera tę pozycję na serwerze. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LibGroup(lib: List<LibItem>, state: UiState, onOpenLib: (LibItem) -> Unit) {
    Text(tr("Your server"), Modifier.padding(top = 4.dp, bottom = 4.dp), fontSize = 12.sp, color = Wmv.text, fontWeight = FontWeight.Bold)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (x in lib) {
            val service = state.services.firstOrNull { it.id == x.serviceId }
            Row(
                Modifier
                    .clip(RoundedCornerShape(50))
                    .background(service?.let { Color(it.argb) } ?: Wmv.violet)
                    .clickable { onOpenLib(x) }
                    .padding(start = 5.dp, end = 12.dp, top = 5.dp, bottom = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val logo = state.logos[x.serviceId] ?: service?.logoUrl
                if (logo != null) AsyncImage(logo, null, Modifier.size(22.dp).clip(RoundedCornerShape(7.dp))) else Spacer(Modifier.size(22.dp))
                Spacer(Modifier.width(7.dp))
                Text(service?.name ?: x.serviceId, fontSize = 13.sp, color = Color.White, fontWeight = FontWeight.Bold)
            }
        }
    }
}

/** Pozycja tylko z biblioteki (nie ma jej w JustWatch). */
@Composable
private fun LibCard(x: LibItem, state: UiState, onOpenLib: (LibItem) -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(Wmv.navy2.copy(alpha = .75f))
            .border(1.dp, Wmv.violet.copy(alpha = .45f), RoundedCornerShape(18.dp))
            .padding(12.dp),
    ) {
        Row {
            val poster = Modifier.width(72.dp).height(108.dp).clip(RoundedCornerShape(10.dp)).background(Wmv.navy3)
            if (x.poster != null) AsyncImage(x.poster, null, poster, contentScale = ContentScale.Crop) else Spacer(poster)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(x.title + (x.year?.let { " ($it)" } ?: ""), fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
                Text(if (x.isShow) tr("Series") else tr("Movie"), fontSize = 12.sp, color = Wmv.muted)
                Gap(10)
                LibGroup(listOf(x), state, onOpenLib)
            }
        }
    }
}
