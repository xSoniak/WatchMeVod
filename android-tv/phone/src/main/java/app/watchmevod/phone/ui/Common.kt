// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.util.lerp
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Casino
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.watchmevod.core.Screen
import app.watchmevod.core.UiState
import app.watchmevod.core.data.Service
import app.watchmevod.phone.R
import coil3.compose.AsyncImage

/** Logo i nazwa, jak w nagłówku na komputerze i TV. */
@Composable
fun Brand(modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Image(painterResource(R.mipmap.ic_launcher), contentDescription = null, modifier = Modifier.size(30.dp))
        Spacer(Modifier.width(10.dp))
        Text(
            buildAnnotatedString {
                append("WatchMe")
                withStyle(SpanStyle(brush = Wmv.gradSoft)) { append("Vod") }
            },
            fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Wmv.text,
        )
    }
}

/**
 * Pastylka nawigacji na dole ekranu – ta sama co na górze w wersji na komputer i TV.
 * Zaznaczenie można przeciągać palcem (jak w HomeBox, bez efektu szkła): w trakcie jedzie za palcem
 * i przyjmuje szerokość zakładki pod nim, przy każdej kolejnej zakładce telefon lekko „tyka”,
 * a po puszczeniu wskakuje na zakładkę pod palcem i ją otwiera. Stuknięcie działa jak dotąd.
 */
@Composable
fun NavPill(current: Screen, onNav: (Screen) -> Unit, modifier: Modifier = Modifier) {
    val tabs = listOf(
        Triple(Screen.START, tr("Start"), Icons.Filled.Home),
        Triple(Screen.TONIGHT, tr("Tonight"), Icons.Filled.Casino),
        Triple(Screen.SEARCH, tr("Search"), Icons.Filled.Search),
        Triple(Screen.SETTINGS, tr("Settings"), Icons.Filled.Settings),
    )
    val selected = tabs.indexOfFirst { it.first == current }.coerceAtLeast(0)
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val currentSelected by rememberUpdatedState(selected)
    val currentOnNav by rememberUpdatedState(onNav)

    // Położenie zakładek w rzędzie (px): początek i szerokość.
    val tabStart = remember { mutableStateMapOf<Int, Float>() }
    val tabSize = remember { mutableStateMapOf<Int, Float>() }
    var dragging by remember { mutableStateOf(false) }
    var finger by remember { mutableFloatStateOf(0f) }
    var hover by remember { mutableIntStateOf(selected) }
    // 0 = zaznaczenie leży na wybranej zakładce, 1 = jedzie za palcem.
    val lift = remember { Animatable(0f) }

    fun indexAt(x: Float): Int {
        if (tabStart.size < tabs.size) return currentSelected
        tabs.indices.forEach { i -> if (x >= tabStart[i]!! && x < tabStart[i]!! + tabSize[i]!!) return i }
        return tabs.indices.minBy { i -> abs(tabStart[i]!! + tabSize[i]!! / 2 - x) }
    }

    fun begin(x: Float) {
        dragging = true
        finger = x
        hover = indexAt(x)
        haptics.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate)
        scope.launch { lift.animateTo(1f, spring(dampingRatio = 0.9f, stiffness = Spring.StiffnessMedium)) }
    }

    fun move(dx: Float) {
        finger += dx
        val i = indexAt(finger)
        if (i != hover) {
            hover = i
            haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
        }
    }

    fun release() {
        if (!dragging) return
        dragging = false
        val target = hover
        if (target != currentSelected) {
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            currentOnNav(tabs[target].first)
        }
        scope.launch { lift.animateTo(0f, spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMediumLow)) }
    }

    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(50),
        color = Wmv.navy2,
        border = BorderStroke(1.dp, Color.White.copy(alpha = .1f)),
        shadowElevation = 12.dp,
    ) {
        Box(Modifier.padding(5.dp)) {
            // --- zaznaczenie (gradient) ---
            val restStart = tabStart[selected]
            val restSize = tabSize[selected]
            if (restStart != null && restSize != null) {
                val t = lift.value
                val total = (tabStart[tabs.lastIndex] ?: 0f) + (tabSize[tabs.lastIndex] ?: 0f)
                val dragSize = tabSize[hover] ?: restSize
                val dragCenter = finger.coerceIn(dragSize / 2, (total - dragSize / 2).coerceAtLeast(dragSize / 2))
                val size = lerp(restSize, dragSize, t)
                val startPx = (lerp(restStart + restSize / 2, dragCenter, t) - size / 2).roundToInt()
                Box(
                    Modifier
                        .matchParentSize()
                        .wrapContentWidth(Alignment.Start, unbounded = true)
                        .offset { IntOffset(startPx, 0) }
                        .width(with(density) { size.toDp() })
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(50))
                        .background(Wmv.gradSoft),
                )
            }
            // --- zakładki ---
            Row(
                Modifier.pointerInput(tabs.size) {
                    detectHorizontalDragGestures(
                        onDragStart = { begin(it.x) },
                        onHorizontalDrag = { change, dx -> change.consume(); move(dx) },
                        onDragEnd = { release() },
                        onDragCancel = { release() },
                    )
                },
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                tabs.forEachIndexed { i, (screen, label, icon) ->
                    val lit = if (dragging) i == hover else i == selected
                    val tint by animateColorAsState(if (lit) Color.White else Wmv.muted, label = "navTint")
                    Row(
                        Modifier
                            .clip(RoundedCornerShape(50))
                            .clickable(role = Role.Tab) { onNav(screen) }
                            .semantics { this.selected = i == selected }
                            .onPlaced { c ->
                                tabStart[i] = c.positionInParent().x
                                tabSize[i] = c.size.width.toFloat()
                            }
                            .padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        // Cztery zakładki z podpisami nie mieszczą się na wąskim telefonie: podpis ma tylko wybrana.
                        Icon(icon, if (i == selected) null else label, Modifier.size(20.dp), tint = tint)
                        if (i == selected) {
                            Spacer(Modifier.width(7.dp))
                            Text(label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = tint)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier.padding(top = 6.dp, bottom = 2.dp), fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
}

/** Karta ustawień. */
@Composable
fun CardBox(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(Wmv.navy2.copy(alpha = .8f))
            .border(1.dp, Color.White.copy(alpha = .06f), RoundedCornerShape(20.dp))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        content = content,
    )
}

/** Krótki komunikat nad pastylką nawigacji. */
@Composable
fun MessageBar(text: String?, modifier: Modifier = Modifier) {
    AnimatedVisibility(text != null, modifier, enter = fadeIn(), exit = fadeOut()) {
        Box(
            Modifier
                .widthIn(max = 520.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(Wmv.navy3)
                .border(1.dp, Wmv.violet.copy(alpha = .5f), RoundedCornerShape(16.dp))
                .padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            Text(text.orEmpty(), fontSize = 14.sp, color = Wmv.text, textAlign = TextAlign.Center)
        }
    }
}

/** Logo serwisu: ikona zainstalowanej aplikacji, logo z JustWatch albo sama nazwa. */
@Composable
fun ServiceLogo(service: Service, state: UiState, size: Dp, modifier: Modifier = Modifier) {
    val icon = state.installed[service.id]?.banner
    val logo = state.logos[service.id] ?: service.logoUrl
    val shape = RoundedCornerShape(size / 4)
    when {
        icon != null -> Image(icon.asImageBitmap(), service.name, modifier.size(size).clip(shape))
        logo != null -> AsyncImage(logo, service.name, modifier.size(size).clip(shape))
        else -> Box(modifier.size(size).clip(shape).background(Color(service.argb)), contentAlignment = Alignment.Center) {
            Text(service.name.take(1), color = Color.White, fontWeight = FontWeight.Bold, fontSize = (size.value * .45f).sp)
        }
    }
}

/** Tytuł w gradiencie, jak „Co dziś oglądamy?” na innych wersjach. */
@Composable
fun GradientTitle(text: String, size: Int = 30) {
    Text(
        text,
        style = TextStyle(
            fontSize = size.sp, fontWeight = FontWeight.ExtraBold, lineHeight = (size + 4).sp,
            brush = androidx.compose.ui.graphics.Brush.horizontalGradient(
                listOf(Color.White, Color(0xFFBFEAFF), Color(0xFFD8C9FF), Color(0xFFFFC4DC)),
            ),
        ),
    )
}

@Composable
fun Gap(h: Int) = Spacer(Modifier.height(h.dp))
