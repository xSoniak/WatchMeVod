// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import app.watchmevod.core.EpisodesDialogState
import app.watchmevod.core.data.EpisodeItem
import app.watchmevod.core.data.Title
import app.watchmevod.core.tr
import coil3.compose.AsyncImage
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs

private val ImdbGold = Color(0xFFF5C518)
private val TierAwesome = Color(0xFF0D8A4E)
private val TierGreat = Color(0xFF29B866)
private val TierGood = Color(0xFFF4C831)
private val TierRegular = Color(0xFFF08A24)
private val TierBad = Color(0xFFE04343)
private val TierGarbage = Color(0xFF7B3FA0)

private fun tierColors(rating: Double?): Pair<Color, Color> = when {
    rating == null -> Wmv.navy3 to Wmv.muted
    rating >= 9.0 -> TierAwesome to Color.White
    rating >= 8.0 -> TierGreat to Color(0xFF072112)
    rating >= 7.0 -> TierGood to Color(0xFF191500)
    rating >= 6.0 -> TierRegular to Color(0xFF1D0E00)
    rating >= 5.0 -> TierBad to Color.White
    else -> TierGarbage to Color.White
}

internal fun fmtImdb(rating: Double?): String = when {
    rating == null -> "—"
    abs(rating - 10.0) < 0.05 -> "10"
    else -> String.format(Locale.US, "%.1f", rating)
}

private fun fmtVotes(votes: Int): String =
    if (votes > 0) NumberFormat.getIntegerInstance().format(votes) else ""

@Composable
internal fun TvImdbBadge(
    t: Title,
    opened: Boolean,
    modifier: Modifier = Modifier,
    onEpisodes: (Title) -> Unit,
) {
    val hasScore = (t.imdb ?: 0.0) > 0.0
    val clickable = t.isShow && t.imdbId != null
    if (!hasScore && !clickable) return
    val shape = RoundedCornerShape(10.dp)
    if (clickable) {
        Surface(
            onClick = { onEpisodes(t) },
            modifier = modifier.focusProperties { canFocus = opened },
            shape = ClickableSurfaceDefaults.shape(shape),
            colors = ClickableSurfaceDefaults.colors(
                containerColor = ImdbGold.copy(alpha = .16f),
                contentColor = Wmv.text,
                focusedContainerColor = ImdbGold.copy(alpha = .32f),
                focusedContentColor = Color.White,
            ),
            border = ClickableSurfaceDefaults.border(
                border = Border(BorderStroke(1.dp, ImdbGold.copy(alpha = .55f))),
                focusedBorder = Border(BorderStroke(3.dp, Color.White)),
            ),
            scale = ClickableSurfaceDefaults.scale(focusedScale = 1.08f),
        ) {
            Column(
                Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                horizontalAlignment = Alignment.End,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("★", fontSize = 14.sp, color = ImdbGold, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.width(4.dp))
                    Text(fmtImdb(t.imdb), fontSize = 15.sp, color = Wmv.text, fontWeight = FontWeight.Bold)
                }
                Text(tr("Episodes") + " ▸", fontSize = 11.sp, color = ImdbGold, fontWeight = FontWeight.SemiBold)
            }
        }
    } else {
        Column(
            modifier = modifier
                .clip(shape)
                .background(ImdbGold.copy(alpha = .12f))
                .border(1.dp, ImdbGold.copy(alpha = .32f), shape)
                .padding(horizontal = 10.dp, vertical = 5.dp),
            horizontalAlignment = Alignment.End,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("★", fontSize = 14.sp, color = ImdbGold, fontWeight = FontWeight.Bold)
                Spacer(Modifier.width(4.dp))
                Text(fmtImdb(t.imdb), fontSize = 15.sp, color = Wmv.text, fontWeight = FontWeight.Bold)
            }
            Text("IMDb", fontSize = 10.sp, color = ImdbGold, fontWeight = FontWeight.SemiBold)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TvEpisodesDialog(epState: EpisodesDialogState, onDismiss: () -> Unit) {
    val title = epState.title
    var selected by remember(epState.title.id, epState.data) { mutableStateOf<Pair<Int, EpisodeItem>?>(null) }
    val firstCell = remember { FocusRequester() }
    val closeBtn = remember { FocusRequester() }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        BackHandler { onDismiss() }
        Box(
            Modifier.fillMaxSize().background(Color.Black.copy(alpha = .72f)).padding(28.dp),
            contentAlignment = Alignment.Center,
        ) {
            Row(
                Modifier
                    .fillMaxSize()
                    .clip(RoundedCornerShape(22.dp))
                    .background(Wmv.navy2)
                    .border(1.dp, Color.White.copy(alpha = .14f), RoundedCornerShape(22.dp))
                    .padding(22.dp),
                horizontalArrangement = Arrangement.spacedBy(22.dp),
            ) {
                // Lewa kolumna: plakat, tytuł, ogólna ocena, Top/Bottom 3
                val sideScroll = rememberScrollState()
                val seasons = epState.data?.seasons.orEmpty().filter { it.episodes.isNotEmpty() }
                val rated = remember(seasons) {
                    seasons.flatMap { s -> s.episodes.mapNotNull { e -> if (e.rating != null) s.season to e else null } }
                }
                Column(
                    Modifier.width(220.dp).fillMaxHeight().verticalScroll(sideScroll),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (title.poster != null) {
                        AsyncImage(
                            title.poster, null,
                            Modifier.width(104.dp).height(156.dp).clip(RoundedCornerShape(10.dp)).background(Wmv.navy3),
                        )
                    }
                    Text(title.title, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = Wmv.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (title.year.isNotEmpty()) Text(title.year, fontSize = 13.sp, color = Wmv.muted)
                    if ((title.imdb ?: 0.0) > 0.0) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("★", fontSize = 16.sp, color = ImdbGold, fontWeight = FontWeight.Bold)
                            Spacer(Modifier.width(4.dp))
                            Text(fmtImdb(title.imdb), fontSize = 17.sp, color = Wmv.text, fontWeight = FontWeight.Bold)
                            val v = title.imdbVotes?.let { fmtVotes(it) }.orEmpty()
                            if (v.isNotEmpty()) Text(" ($v)", fontSize = 12.sp, color = Wmv.muted)
                        }
                    }
                    val src = epState.data?.let { if (it.source == "tvmaze") "TVMaze" else "IMDb" }
                    if (src != null) Text(tr("Ratings: {source}", "source" to src), fontSize = 12.sp, color = Wmv.muted)

                    if (rated.size >= 2) {
                        val high = remember(rated) { rated.sortedWith(compareByDescending<Pair<Int, EpisodeItem>> { it.second.rating ?: 0.0 }.thenByDescending { it.second.votes }).take(3) }
                        val low = remember(rated) { rated.sortedWith(compareBy<Pair<Int, EpisodeItem>> { it.second.rating ?: 99.0 }.thenByDescending { it.second.votes }).take(3) }
                        TvRankBlock(tr("Highest rated"), high)
                        TvRankBlock(tr("Lowest rated"), low)
                    }
                }

                // Prawa kolumna: legenda + zamknij + pasek szczegółów + siatka odcinków
                Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        FlowRow(
                            Modifier.weight(1f),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            TvLegendDot(TierAwesome, tr("Awesome"))
                            TvLegendDot(TierGreat, tr("Great"))
                            TvLegendDot(TierGood, tr("Good"))
                            TvLegendDot(TierRegular, tr("Regular"))
                            TvLegendDot(TierBad, tr("Bad"))
                            TvLegendDot(TierGarbage, tr("Garbage"))
                        }
                        Spacer(Modifier.width(12.dp))
                        Pill(tr("Close"), onDismiss, Modifier.focusRequester(closeBtn))
                    }

                    val err = epState.error
                    when {
                        epState.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                CircularProgressIndicator(color = Wmv.cyan, strokeWidth = 3.dp)
                                Spacer(Modifier.height(12.dp))
                                Text(tr("Loading episode ratings…"), fontSize = 15.sp, color = Wmv.muted)
                            }
                        }
                        err != null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text(err, fontSize = 16.sp, color = Color(0xFFFF8A8A), textAlign = TextAlign.Center)
                        }
                        seasons.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text(tr("No episode ratings available for this series."), fontSize = 16.sp, color = Wmv.muted, textAlign = TextAlign.Center)
                        }
                        else -> {
                            val detailText = selected?.let { (sn, ep) ->
                                buildString {
                                    append("S").append(sn).append("E").append(ep.episode)
                                    if (ep.title.isNotBlank()) append(" · ").append(ep.title)
                                    if (ep.rating != null) append(" · ★ ").append(fmtImdb(ep.rating))
                                    if (ep.votes > 0) append(" (").append(tr("{n} votes", "n" to fmtVotes(ep.votes))).append(")")
                                }
                            } ?: tr("Select an episode to see details.")
                            Text(
                                detailText,
                                fontSize = 15.sp,
                                color = if (selected != null) Wmv.text else Wmv.muted,
                                fontWeight = if (selected != null) FontWeight.SemiBold else FontWeight.Normal,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Wmv.navy3.copy(alpha = .55f))
                                    .padding(horizontal = 12.dp, vertical = 8.dp),
                            )

                            // Przy ciągłej numeracji między sezonami (np. One Piece, Klan) układamy wiersze po pozycji
                            // w sezonie i wirtualizujemy je przez LazyColumn, żeby nie tworzyć tysięcy komórek naraz.
                            val maxEp = remember(seasons) { seasons.maxOf { s -> s.episodes.maxOf { it.episode } } }
                            val maxLen = remember(seasons) { seasons.maxOf { it.episodes.size } }
                            val continuous = remember(seasons) {
                                seasons.any { it.episodes.first().episode > 20 } || (maxEp > 60 && maxEp > maxLen * 2)
                            }
                            val rowCount = if (continuous) maxLen else maxEp
                            val maps = remember(seasons, continuous) {
                                if (continuous) emptyList() else seasons.map { s -> s.episodes.associateBy { it.episode } }
                            }
                            val firstPos = remember(seasons, continuous) {
                                var found: Pair<Int, Int>? = null
                                outer@ for (r in 0 until rowCount) {
                                    for (si in seasons.indices) {
                                        val ep = if (continuous) seasons[si].episodes.getOrNull(r) else maps[si][r + 1]
                                        if (ep != null) { found = r to si; break@outer }
                                    }
                                }
                                found
                            }
                            val hScroll = rememberScrollState()

                            // Przyklejony nagłówek sezonów S1..Sn (wspólne przewijanie poziome z wierszami).
                            Row(Modifier.fillMaxWidth()) {
                                Box(Modifier.width(42.dp).height(26.dp))
                                Row(
                                    Modifier.weight(1f).horizontalScroll(hScroll),
                                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                                ) {
                                    for (s in seasons) {
                                        Box(Modifier.width(54.dp).height(26.dp), contentAlignment = Alignment.Center) {
                                            Text("S${s.season}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Wmv.muted)
                                        }
                                    }
                                }
                            }

                            LazyColumn(
                                Modifier.weight(1f).fillMaxWidth(),
                                verticalArrangement = Arrangement.spacedBy(5.dp),
                            ) {
                                items(rowCount, key = { it }) { r ->
                                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                        Box(Modifier.width(42.dp).height(36.dp), contentAlignment = Alignment.CenterEnd) {
                                            Text(
                                                if (continuous) "#${r + 1}" else "E${r + 1}",
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Wmv.muted,
                                                modifier = Modifier.padding(end = 8.dp),
                                            )
                                        }
                                        Row(
                                            Modifier.weight(1f).horizontalScroll(hScroll),
                                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                                        ) {
                                            seasons.forEachIndexed { si, s ->
                                                val ep = if (continuous) s.episodes.getOrNull(r) else maps[si][r + 1]
                                                if (ep != null) {
                                                    val (bg, fg) = tierColors(ep.rating)
                                                    val isFirst = firstPos?.first == r && firstPos.second == si
                                                    Surface(
                                                        onClick = { selected = s.season to ep },
                                                        modifier = (if (isFirst) Modifier.focusRequester(firstCell) else Modifier)
                                                            .width(54.dp)
                                                            .height(36.dp)
                                                            .onFocusChanged { if (it.isFocused) selected = s.season to ep },
                                                        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(7.dp)),
                                                        colors = ClickableSurfaceDefaults.colors(
                                                            containerColor = bg, contentColor = fg,
                                                            focusedContainerColor = bg, focusedContentColor = fg,
                                                        ),
                                                        border = ClickableSurfaceDefaults.border(
                                                            focusedBorder = Border(BorderStroke(3.dp, Color.White)),
                                                        ),
                                                        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.1f),
                                                    ) {
                                                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                                            Text(fmtImdb(ep.rating), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = fg)
                                                        }
                                                    }
                                                } else {
                                                    Spacer(Modifier.width(54.dp).height(36.dp))
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            LaunchedEffect(epState.data) { runCatching { firstCell.requestFocus() } }
                        }
                    }
                    LaunchedEffect(epState.loading, epState.error) {
                        if (epState.loading || epState.error != null || seasons.isEmpty()) runCatching { closeBtn.requestFocus() }
                    }
                }
            }
        }
    }
}

@Composable
private fun TvLegendDot(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(5.dp))
        Text(label, fontSize = 12.sp, color = Wmv.muted)
    }
}

@Composable
private fun TvRankBlock(heading: String, list: List<Pair<Int, EpisodeItem>>) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(heading, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Wmv.muted)
        for ((sn, ep) in list) {
            val (bg, fg) = tierColors(ep.rating)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier.width(34.dp).clip(RoundedCornerShape(5.dp)).background(bg).padding(vertical = 2.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(fmtImdb(ep.rating), fontSize = 11.sp, fontWeight = FontWeight.Bold, color = fg)
                }
                Spacer(Modifier.width(6.dp))
                Text(
                    "S${sn}E${ep.episode}" + if (ep.title.isNotBlank()) " ${ep.title}" else "",
                    fontSize = 12.sp,
                    color = Wmv.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
