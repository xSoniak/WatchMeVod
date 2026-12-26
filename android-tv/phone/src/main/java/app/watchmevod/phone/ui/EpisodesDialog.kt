// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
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
internal fun ImdbBadge(t: Title, onEpisodes: ((Title) -> Unit)?) {
    val hasScore = (t.imdb ?: 0.0) > 0.0
    val showEpisodes = t.isShow && t.imdbId != null
    val clickable = showEpisodes && onEpisodes != null
    if (!hasScore && !showEpisodes) return
    val shape = RoundedCornerShape(10.dp)
    Column(
        modifier = Modifier
            .clip(shape)
            .background(ImdbGold.copy(alpha = if (showEpisodes) .16f else .11f))
            .border(1.dp, ImdbGold.copy(alpha = if (showEpisodes) .55f else .32f), shape)
            .then(if (clickable) Modifier.clickable { onEpisodes(t) } else Modifier)
            .padding(horizontal = 8.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.End,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("★", fontSize = 12.sp, color = ImdbGold, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(3.dp))
            Text(fmtImdb(t.imdb), fontSize = 13.sp, color = Wmv.text, fontWeight = FontWeight.Bold)
        }
        Text(
            if (showEpisodes) tr("Episodes") + " ▸" else "IMDb",
            fontSize = 9.sp,
            color = ImdbGold,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EpisodesDialog(epState: EpisodesDialogState, onDismiss: () -> Unit) {
    val title = epState.title
    var selected by remember(epState.title.id, epState.data) { mutableStateOf<Pair<Int, EpisodeItem>?>(null) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .padding(12.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(Wmv.navy2)
                .border(1.dp, Color.White.copy(alpha = .12f), RoundedCornerShape(20.dp))
                .padding(14.dp),
        ) {
            // Nagłówek z plakatem, tytułem, ogólną oceną i przyciskiem zamknięcia
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                val poster = Modifier.width(52.dp).height(78.dp).clip(RoundedCornerShape(8.dp)).background(Wmv.navy3)
                if (title.poster != null) AsyncImage(title.poster, null, poster, contentScale = ContentScale.Crop) else Spacer(poster)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(title.title, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Wmv.text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (title.year.isNotEmpty()) {
                            Text(title.year, fontSize = 12.sp, color = Wmv.muted)
                            Spacer(Modifier.width(8.dp))
                        }
                        if ((title.imdb ?: 0.0) > 0.0) {
                            Text("★", fontSize = 13.sp, color = ImdbGold, fontWeight = FontWeight.Bold)
                            Spacer(Modifier.width(3.dp))
                            Text(fmtImdb(title.imdb), fontSize = 14.sp, color = Wmv.text, fontWeight = FontWeight.Bold)
                            val v = title.imdbVotes?.let { fmtVotes(it) }.orEmpty()
                            if (v.isNotEmpty()) Text(" ($v)", fontSize = 11.sp, color = Wmv.muted)
                        }
                    }
                    val src = epState.data?.let { if (it.source == "tvmaze") "TVMaze" else "IMDb" }
                    if (src != null) {
                        Text(tr("Ratings: {source}", "source" to src), fontSize = 11.sp, color = Wmv.muted)
                    }
                }
                IconButton(onClick = onDismiss, modifier = Modifier.size(34.dp)) {
                    Icon(Icons.Filled.Close, tr("Close"), tint = Wmv.text)
                }
            }

            Spacer(Modifier.height(10.dp))

            // Legenda kolorów
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                LegendDot(TierAwesome, tr("Awesome"))
                LegendDot(TierGreat, tr("Great"))
                LegendDot(TierGood, tr("Good"))
                LegendDot(TierRegular, tr("Regular"))
                LegendDot(TierBad, tr("Bad"))
                LegendDot(TierGarbage, tr("Garbage"))
            }

            Spacer(Modifier.height(8.dp))

            val err = epState.error
            when {
                epState.loading -> Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        CircularProgressIndicator(color = Wmv.cyan, strokeWidth = 2.5.dp)
                        Spacer(Modifier.height(10.dp))
                        Text(tr("Loading episode ratings…"), fontSize = 13.sp, color = Wmv.muted)
                    }
                }
                err != null -> Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                    Text(err, fontSize = 14.sp, color = Color(0xFFFF8A8A), textAlign = TextAlign.Center)
                }
                else -> {
                    val seasons = epState.data?.seasons.orEmpty().filter { it.episodes.isNotEmpty() }
                    if (seasons.isEmpty()) {
                        Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                            Text(tr("No episode ratings available for this series."), fontSize = 14.sp, color = Wmv.muted, textAlign = TextAlign.Center)
                        }
                    } else {
                        // Pasek szczegółów wybranego odcinka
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
                            fontSize = 13.sp,
                            color = if (selected != null) Wmv.text else Wmv.muted,
                            fontWeight = if (selected != null) FontWeight.SemiBold else FontWeight.Normal,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(Wmv.navy3.copy(alpha = .55f))
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                        )
                        Spacer(Modifier.height(8.dp))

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
                        val rated = remember(seasons) {
                            seasons.flatMap { s -> s.episodes.mapNotNull { e -> if (e.rating != null) s.season to e else null } }
                        }
                        val hScroll = rememberScrollState()

                        // Przyklejony nagłówek sezonów S1..Sn (wspólne przewijanie poziome z wierszami).
                        Row(Modifier.fillMaxWidth()) {
                            Box(Modifier.width(36.dp).height(24.dp))
                            Row(
                                Modifier.weight(1f).horizontalScroll(hScroll),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                            ) {
                                for (s in seasons) {
                                    Box(Modifier.width(46.dp).height(24.dp), contentAlignment = Alignment.Center) {
                                        Text("S${s.season}", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Wmv.muted)
                                    }
                                }
                            }
                        }
                        Spacer(Modifier.height(4.dp))

                        LazyColumn(
                            Modifier.weight(1f).fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            items(rowCount, key = { it }) { r ->
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Box(Modifier.width(36.dp).height(32.dp), contentAlignment = Alignment.CenterEnd) {
                                        Text(
                                            if (continuous) "#${r + 1}" else "E${r + 1}",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = Wmv.muted,
                                            modifier = Modifier.padding(end = 6.dp),
                                        )
                                    }
                                    Row(
                                        Modifier.weight(1f).horizontalScroll(hScroll),
                                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        seasons.forEachIndexed { si, s ->
                                            val ep = if (continuous) s.episodes.getOrNull(r) else maps[si][r + 1]
                                            if (ep != null) {
                                                val (bg, fg) = tierColors(ep.rating)
                                                val active = selected?.first == s.season && selected?.second?.episode == ep.episode
                                                Box(
                                                    modifier = Modifier
                                                        .width(46.dp)
                                                        .height(32.dp)
                                                        .clip(RoundedCornerShape(6.dp))
                                                        .background(bg)
                                                        .then(if (active) Modifier.border(2.dp, Color.White, RoundedCornerShape(6.dp)) else Modifier)
                                                        .clickable { selected = s.season to ep },
                                                    contentAlignment = Alignment.Center,
                                                ) {
                                                    Text(fmtImdb(ep.rating), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = fg)
                                                }
                                            } else {
                                                Spacer(Modifier.width(46.dp).height(32.dp))
                                            }
                                        }
                                    }
                                }
                            }
                            if (rated.size >= 2) {
                                item(key = "rank") {
                                    Spacer(Modifier.height(14.dp))
                                    val high = remember(rated) { rated.sortedWith(compareByDescending<Pair<Int, EpisodeItem>> { it.second.rating ?: 0.0 }.thenByDescending { it.second.votes }).take(3) }
                                    val low = remember(rated) { rated.sortedWith(compareBy<Pair<Int, EpisodeItem>> { it.second.rating ?: 99.0 }.thenByDescending { it.second.votes }).take(3) }
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                        RankList(tr("Highest rated"), high, Modifier.weight(1f)) { selected = it }
                                        RankList(tr("Lowest rated"), low, Modifier.weight(1f)) { selected = it }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LegendDot(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(9.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(4.dp))
        Text(label, fontSize = 11.sp, color = Wmv.muted)
    }
}

@Composable
private fun RankList(heading: String, list: List<Pair<Int, EpisodeItem>>, modifier: Modifier, onPick: (Pair<Int, EpisodeItem>) -> Unit) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(heading, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Wmv.muted)
        for (pair in list) {
            val (sn, ep) = pair
            val (bg, fg) = tierColors(ep.rating)
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(6.dp)).clickable { onPick(pair) }.padding(vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.width(32.dp).clip(RoundedCornerShape(5.dp)).background(bg).padding(vertical = 2.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(fmtImdb(ep.rating), fontSize = 11.sp, fontWeight = FontWeight.Bold, color = fg)
                }
                Spacer(Modifier.width(6.dp))
                Text(
                    "S${sn}E${ep.episode}" + if (ep.title.isNotBlank()) " ${ep.title}" else "",
                    fontSize = 11.sp,
                    color = Wmv.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
