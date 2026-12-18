// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.IconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.watchmevod.core.UiState
import app.watchmevod.core.data.ContinueItem
import app.watchmevod.core.data.Service
import coil3.compose.AsyncImage
import java.util.Calendar

private fun greeting(): String = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
    in 5..10 -> tr("Good morning")
    in 11..17 -> tr("Have a nice day")
    in 18..22 -> tr("Good evening")
    else -> tr("Good night")
}

@Composable
fun StartScreen(
    state: UiState,
    padding: PaddingValues,
    onSearch: () -> Unit,
    onSettings: () -> Unit,
    onCloseSyncHint: () -> Unit,
    onOpen: (Service) -> Unit,
    onContinue: (ContinueItem) -> Unit,
    sitesShared: Boolean,
    onSaveSite: SaveSite,
    onRemoveSite: (String) -> Unit,
) {
    var editing by rememberSaveable { mutableStateOf<String?>(null) } // id strony, „new” albo null
    val mine = state.services.filter { it.id in state.mine }
    val others = state.services.filter { it.id !in state.mine }.sortedBy { if (it.id in state.installed) 0 else 1 }
    LazyVerticalGrid(
        columns = GridCells.Adaptive(100.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = padding,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        full { Brand(Modifier.padding(top = 8.dp)) }
        full {
            Column {
                Text(greeting().uppercase(), fontSize = 12.sp, letterSpacing = 2.sp, color = Wmv.muted, fontWeight = FontWeight.Bold)
                GradientTitle(tr("What are we watching today?"))
                Gap(12)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(50))
                        .background(Wmv.navy3.copy(alpha = .7f))
                        .clickable(onClick = onSearch)
                        .padding(horizontal = 18.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.Search, null, Modifier.size(20.dp), tint = Wmv.muted)
                    Spacer(Modifier.width(10.dp))
                    Text(tr("Where can I watch it? Type a title"), fontSize = 15.sp, color = Wmv.muted)
                }
                state.settings?.sync?.let {
                    Gap(10)
                    Text(tr("Connected to the computer {name}", "name" to it.pcName), fontSize = 13.sp, color = Wmv.muted)
                }
                state.cloud?.let {
                    Gap(10)
                    Text(tr("Sync: {server} · {name}", "server" to it.serverName, "name" to it.userName), fontSize = 13.sp, color = Wmv.muted)
                }
            }
        }
        val cont = state.contVisible
        if (cont.isNotEmpty()) full {
            Column {
                SectionTitle(tr("Continue watching"))
                Gap(6)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(cont, key = { it.key }) { ContinueCard(it, state) { onContinue(it) } }
                }
            }
        } else if (state.settings?.let { !it.syncHintDone && it.sync == null } == true && state.cloud == null) full {
            // Tylko dla nowego urządzenia: znika po „X” albo po pierwszym połączeniu (serwer lub komputer).
            CardBox(Modifier.clickable(onClick = onSettings)) {
                Row(verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        Text(tr("Continue watching"), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
                        Text(
                            tr("Connect the phone to a sync server or to WatchMeVod on your computer (Settings), and what you have started in all services shows up here."),
                            fontSize = 13.sp, color = Wmv.muted,
                        )
                    }
                    IconButton(onClick = onCloseSyncHint, modifier = Modifier.size(36.dp)) {
                        Icon(Icons.Filled.Close, tr("Close"), Modifier.size(20.dp), tint = Wmv.muted)
                    }
                }
            }
        }
        if (mine.isNotEmpty()) {
            full { SectionTitle(tr("My platforms")) }
            items(mine, key = { it.id }) { s ->
                ServiceTile(s, state, onLongClick = if (s.custom && !s.fromPc) ({ editing = s.id }) else null) { onOpen(s) }
            }
        }
        // „Pozostałe” kończy kafelek „+ Dodaj stronę”, więc sekcja jest zawsze widoczna.
        full { SectionTitle(if (mine.isEmpty()) tr("Services") else tr("Other")) }
        items(others, key = { it.id }) { ServiceTile(it, state) { onOpen(it) } }
        item(key = "add-site") { AddSiteTile { editing = "new" } }
    }
    editing?.let { id ->
        SiteDialog(state.services.firstOrNull { it.id == id && it.custom }, sitesShared, onSaveSite, onRemoveSite) { editing = null }
    }
}

private fun LazyGridScope.full(content: @Composable () -> Unit) =
    item(span = { GridItemSpan(maxLineSpan) }) { content() }

@Composable
private fun ServiceTile(service: Service, state: UiState, onLongClick: (() -> Unit)? = null, onClick: () -> Unit) {
    val installed = service.id in state.installed || service.custom
    val brand = Color(service.argb)
    Column(
        Modifier
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.verticalGradient(listOf(brand.copy(alpha = .45f), Wmv.navy2)))
            .border(1.dp, Color.White.copy(alpha = .07f), RoundedCornerShape(18.dp))
            .combinedClickable(onLongClick = onLongClick, onClick = onClick)
            .padding(vertical = 14.dp, horizontal = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        ServiceLogo(service, state, 48.dp, Modifier.alpha(if (installed) 1f else .55f))
        Gap(8)
        Text(
            service.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Wmv.text,
            maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center,
        )
        if (service.custom) Text(tr("website"), fontSize = 10.sp, color = Wmv.muted, maxLines = 1)
        else if (!installed) Text(tr("not installed"), fontSize = 10.sp, color = Wmv.muted, maxLines = 1)
    }
}

/** Karta „Oglądaj dalej”: okładka, logo serwisu, tytuł, odcinek i pasek postępu. */
@Composable
private fun ContinueCard(item: ContinueItem, state: UiState, onClick: () -> Unit) {
    val service = state.services.firstOrNull { it.id == item.serviceId }
    val brand = service?.let { Color(it.argb) } ?: Wmv.violet
    Box(
        Modifier
            .width(240.dp)
            .aspectRatio(16f / 9f)
            .clip(RoundedCornerShape(16.dp))
            .background(Brush.verticalGradient(listOf(brand.copy(alpha = .5f), Wmv.navy)))
            .clickable(onClick = onClick),
    ) {
        if (item.image != null) AsyncImage(item.image, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.35f to Color.Transparent, 1f to Color(0xEB050810))))
        state.logos[item.serviceId]?.let { logo ->
            AsyncImage(logo, service?.name, Modifier.padding(8.dp).size(24.dp).clip(RoundedCornerShape(7.dp)))
        }
        Column(Modifier.align(Alignment.BottomStart).padding(start = 10.dp, end = 10.dp, bottom = 10.dp)) {
            Text(
                item.title ?: service?.name.orEmpty(), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Color.White,
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOfNotNull(item.subtitle, service?.name).joinToString(" · "), fontSize = 11.sp, color = Wmv.muted,
                maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
        item.progress?.takeIf { it > 0 }?.let { p ->
            Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color.White.copy(alpha = .15f))) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(p.coerceIn(.03, 1.0).toFloat()).background(Wmv.bar))
            }
        }
    }
}
