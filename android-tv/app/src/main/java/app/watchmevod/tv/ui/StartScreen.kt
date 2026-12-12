// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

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
import app.watchmevod.tv.UiState
import app.watchmevod.tv.data.Service
import coil3.compose.AsyncImage
import java.util.Calendar

private fun greeting(): String = when (Calendar.getInstance().get(Calendar.HOUR_OF_DAY)) {
    in 5..10 -> "Dzień dobry"
    in 11..17 -> "Miłego dnia"
    in 18..22 -> "Dobry wieczór"
    else -> "Dobranoc"
}

/** Margines bezpieczny od krawędzi ekranu TV. */
private val Edge = 48.dp

@Composable
fun StartScreen(
    state: UiState,
    onSearch: () -> Unit,
    onSettings: () -> Unit,
    onOpen: (Service) -> Unit,
) {
    val mine = state.services.filter { it.id in state.mine }
    val others = state.services.filter { it.id !in state.mine }
        .sortedBy { if (it.id in state.installed) 0 else 1 }
    val firstTile = remember { FocusRequester() }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 24.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item {
            Row(Modifier.fillMaxWidth().padding(horizontal = Edge), verticalAlignment = Alignment.CenterVertically) {
                Brand()
                Spacer(Modifier.weight(1f))
                Pill("Szukaj", onSearch, leading = { Icon(Icons.Filled.Search, null, Modifier.size(18.dp)) })
                Spacer(Modifier.width(12.dp))
                Pill("Ustawienia", onSettings, leading = { Icon(Icons.Filled.Settings, null, Modifier.size(18.dp)) })
            }
        }
        item {
            Column(Modifier.padding(horizontal = Edge)) {
                Text(greeting().uppercase(), fontSize = 13.sp, letterSpacing = 2.sp, color = Wmv.muted, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(2.dp))
                Text(
                    "Co dziś oglądamy?",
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
                        Text("Gdzie obejrzę? Wpisz tytuł filmu lub serialu", fontSize = 16.sp)
                    }
                }
                state.settings?.sync?.let {
                    Spacer(Modifier.height(14.dp))
                    Text("Połączono z komputerem ${it.pcName}", fontSize = 15.sp, color = Wmv.muted)
                }
            }
        }
        if (mine.isNotEmpty()) item {
            Column {
                SectionTitle("Moje platformy", Modifier.padding(horizontal = Edge))
                TileRow(mine, state, onOpen, firstTile)
            }
        }
        if (others.isNotEmpty()) item {
            Column {
                SectionTitle(if (mine.isEmpty()) "Serwisy" else "Pozostałe", Modifier.padding(horizontal = Edge))
                TileRow(others, state, onOpen, if (mine.isEmpty()) firstTile else null)
            }
        }
    }
    LaunchedEffect(state.services.isNotEmpty() && state.settings != null) { runCatching { firstTile.requestFocus() } }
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
                Modifier.fillMaxSize().alpha(if (app == null && !focused) .5f else 1f)
                    .background(Brush.verticalGradient(listOf(brand.copy(alpha = .55f), Wmv.navy))),
                contentAlignment = Alignment.Center,
            ) {
                val banner = app?.banner
                val logo = state.logos[service.id]
                when {
                    banner != null && banner.width > banner.height -> Image(
                        banner.asImageBitmap(), contentDescription = service.name,
                        modifier = Modifier.fillMaxSize(), contentScale = ContentScale.Crop,
                    )
                    banner != null -> Image(banner.asImageBitmap(), service.name, Modifier.size(60.dp))
                    logo != null -> AsyncImage(
                        model = logo, contentDescription = service.name,
                        modifier = Modifier.size(60.dp).background(Color.Transparent, RoundedCornerShape(16.dp)),
                    )
                    else -> Text(service.name, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Color.White, textAlign = TextAlign.Center)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(service.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Wmv.text)
        if (app == null) Text("Nie zainstalowano", fontSize = 12.sp, color = Wmv.muted)
    }
}
