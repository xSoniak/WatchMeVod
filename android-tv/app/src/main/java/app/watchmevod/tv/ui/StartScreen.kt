// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import app.watchmevod.core.Screen
import app.watchmevod.core.UiState
import app.watchmevod.core.data.ContinueItem
import app.watchmevod.core.data.Service
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import coil3.compose.AsyncImage
import java.util.Calendar

private fun greeting(): String = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
    in 5..10 -> tr("Good morning")
    in 11..17 -> tr("Have a nice day")
    in 18..22 -> tr("Good evening")
    else -> tr("Good night")
}

/** Margines bezpieczny od krawędzi ekranu TV. */
private val Edge = 48.dp

@Composable
fun StartScreen(
    state: UiState,
    onSearch: () -> Unit,
    onNav: (Screen) -> Unit,
    onOpen: (Service) -> Unit,
    onContinue: (ContinueItem) -> Unit,
) {
    val mine = state.services.filter { it.id in state.mine }
    val others = state.services.filter { it.id !in state.mine }
        .sortedBy { if (it.id in state.installed) 0 else 1 }
    val firstTile = remember { FocusRequester() }
    val firstCont = remember { FocusRequester() }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 24.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item {
            TopBar(Screen.START, onNav, Modifier.padding(horizontal = Edge))
        }
        item {
            Column(Modifier.padding(horizontal = Edge)) {
                Text(greeting().uppercase(), fontSize = 13.sp, letterSpacing = 2.sp, color = Wmv.muted, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(2.dp))
                Text(
                    tr("What are we watching today?"),
                    style = TextStyle(
                        fontSize = 40.sp, fontWeight = FontWeight.ExtraBold,
                        brush = Brush.horizontalGradient(listOf(Color.White, Color(0xFFBFEAFF), Color(0xFFD8C9FF), Color(0xFFFFC4DC))),
                    ),
                )
                Spacer(Modifier.height(12.dp))
                Surface(
                    onClick = onSearch,
                    modifier = Modifier.width(560.dp),
                    shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(50)),
                    colors = ClickableSurfaceDefaults.colors(
                        containerColor = Wmv.navy3.copy(alpha = .7f), contentColor = Wmv.muted,
                        focusedContainerColor = Wmv.navy3, focusedContentColor = Wmv.text,
                    ),
                    border = ClickableSurfaceDefaults.border(
                        border = Border(BorderStroke(1.dp, Wmv.navy3)),
                        focusedBorder = Border(BorderStroke(2.dp, Wmv.cyan)),
                    ),
                    scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
                ) {
                    Row(Modifier.padding(horizontal = 22.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Search, null, Modifier.size(22.dp))
                        Spacer(Modifier.width(12.dp))
                        Text(tr("Where can I watch it? Type a movie or show title"), fontSize = 16.sp)
                    }
                }
                state.settings?.sync?.let {
                    Spacer(Modifier.height(14.dp))
                    Text(tr("Connected to the computer {name}", "name" to it.pcName), fontSize = 15.sp, color = Wmv.muted)
                }
                state.cloud?.let {
                    Spacer(Modifier.height(14.dp))
                    Text(tr("Sync: {server} · {name}", "server" to it.serverName, "name" to it.userName), fontSize = 15.sp, color = Wmv.muted)
                }
            }
        }
        if (state.contVisible.isNotEmpty()) item {
            Column {
                SectionTitle(tr("Continue watching"), Modifier.padding(horizontal = Edge))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp), contentPadding = PaddingValues(vertical = 12.dp, horizontal = Edge)) {
                    itemsIndexed(state.contVisible, key = { _, it -> it.key }) { i, it ->
                        ContinueCard(it, state, onClick = { onContinue(it) }, modifier = if (i == 0) Modifier.focusRequester(firstCont) else Modifier)
                    }
                }
            }
        }
        if (mine.isNotEmpty()) item {
            Column {
                SectionTitle(tr("My platforms"), Modifier.padding(horizontal = Edge))
                TileRow(mine, state, onOpen, firstTile)
            }
        }
        if (others.isNotEmpty()) item {
            Column {
                SectionTitle(if (mine.isEmpty()) tr("Services") else tr("Other"), Modifier.padding(horizontal = Edge))
                TileRow(others, state, onOpen, if (mine.isEmpty()) firstTile else null)
            }
        }
    }
    // Na start (tylko przy pierwszym wejściu): pierwsza pozycja „Oglądaj dalej”, a bez niej pierwszy kafelek serwisu.
    var focusedOnce by remember { mutableStateOf(false) }
    LaunchedEffect(state.services.isNotEmpty() && state.settings != null) {
        if (!focusedOnce && state.services.isNotEmpty() && state.settings != null) {
            focusedOnce = true
            runCatching { if (state.contVisible.isNotEmpty()) firstCont.requestFocus() else firstTile.requestFocus() }
        }
    }
}

@Composable
private fun TileRow(list: List<Service>, state: UiState, onOpen: (Service) -> Unit, first: FocusRequester?) {
    LazyRow(horizontalArrangement = Arrangement.spacedBy(16.dp), contentPadding = PaddingValues(vertical = 12.dp, horizontal = Edge)) {
        itemsIndexed(list, key = { _, s -> s.id }) { i, s ->
            ServiceTile(
                s, state,
                onClick = { onOpen(s) },
                modifier = if (i == 0 && first != null) Modifier.focusRequester(first) else Modifier,
            )
        }
    }
}

@Composable
fun ServiceTile(service: Service, state: UiState, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val app = state.installed[service.id]
    val brand = Color(service.argb)
    var focused by remember { mutableStateOf(false) }
    Column(modifier.width(192.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Surface(
            onClick = onClick,
            modifier = Modifier.width(192.dp).height(108.dp).onFocusChanged { focused = it.isFocused },
            shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(18.dp)),
            colors = ClickableSurfaceDefaults.colors(containerColor = Wmv.navy2, focusedContainerColor = Wmv.navy2),
            border = ClickableSurfaceDefaults.border(
                border = Border(BorderStroke(1.dp, Color.White.copy(alpha = .08f))),
                focusedBorder = Border(BorderStroke(3.dp, Color.White)),
            ),
            scale = ClickableSurfaceDefaults.scale(focusedScale = 1.1f),
        ) {
            Box(
                Modifier.fillMaxSize().alpha(if (app == null && !service.custom && !focused) .5f else 1f)
                    .background(Brush.verticalGradient(listOf(brand.copy(alpha = .55f), Wmv.navy))),
                contentAlignment = Alignment.Center,
            ) {
                val banner = app?.banner
                val logo = state.logos[service.id] ?: service.logoUrl
                when {
                    banner != null && banner.width > banner.height -> Image(
                        banner.asImageBitmap(), contentDescription = service.name,
                        modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Crop,
                    )
                    banner != null -> Image(banner.asImageBitmap(), service.name, Modifier.size(60.dp))
                    logo != null -> AsyncImage(
                        model = logo, contentDescription = service.name,
                        modifier = Modifier.size(60.dp).clip(RoundedCornerShape(16.dp)),
                    )
                    else -> Text(service.name, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Color.White, textAlign = TextAlign.Center)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(service.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Wmv.text)
        if (service.custom) Text(tr("Website"), fontSize = 12.sp, color = Wmv.muted)
        else if (app == null) Text(tr("Not installed"), fontSize = 12.sp, color = Wmv.muted)
    }
}

/** Karta „Oglądaj dalej”: okładka, logo serwisu, tytuł, odcinek i pasek postępu. */
@Composable
private fun ContinueCard(item: ContinueItem, state: UiState, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val service = state.services.firstOrNull { it.id == item.serviceId }
    val brand = service?.let { Color(it.argb) } ?: Wmv.cyan
    Surface(
        onClick = onClick,
        modifier = modifier.width(256.dp).height(144.dp),
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(18.dp)),
        colors = ClickableSurfaceDefaults.colors(containerColor = Wmv.navy2, focusedContainerColor = Wmv.navy2),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, Color.White.copy(alpha = .08f))),
            focusedBorder = Border(BorderStroke(3.dp, Color.White)),
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.08f),
    ) {
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(brand.copy(alpha = .5f), Wmv.navy)))) {
            if (item.image != null) {
                AsyncImage(item.image, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            }
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.35f to Color.Transparent, 1f to Color(0xEB050810))))
            state.logos[item.serviceId]?.let { logo ->
                AsyncImage(logo, service?.name, Modifier.padding(9.dp).size(28.dp).clip(RoundedCornerShape(8.dp)))
            }
            Column(Modifier.align(Alignment.BottomStart).padding(start = 12.dp, end = 12.dp, bottom = 12.dp)) {
                Text(
                    item.title ?: service?.name.orEmpty(), fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Color.White,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                Text(
                    listOfNotNull(item.subtitle, service?.name).joinToString(" · "), fontSize = 12.sp, color = Wmv.muted,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            item.progress?.takeIf { it > 0 }?.let { p ->
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color.White.copy(alpha = .15f))) {
                    Box(
                        Modifier.fillMaxHeight().fillMaxWidth(p.coerceIn(.03, 1.0).toFloat())
                            .background(Brush.horizontalGradient(listOf(Wmv.cyan, Wmv.violet, Wmv.pink))),
                    )
                }
            }
        }
    }
}
