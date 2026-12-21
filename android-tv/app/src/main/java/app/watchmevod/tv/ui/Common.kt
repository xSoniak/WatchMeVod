// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.material.icons.filled.Casino
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import app.watchmevod.tv.R

/** Logo i nazwa w lewym górnym rogu. */
@Composable
fun Brand(modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Image(painterResource(R.mipmap.ic_launcher), contentDescription = null, modifier = Modifier.size(36.dp))
        Spacer(Modifier.width(12.dp))
        Text(
            buildAnnotatedString {
                append("WatchMe")
                withStyle(SpanStyle(brush = Wmv.gradSoft)) { append("Vod") }
            },
            style = TextStyle(fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, color = Wmv.text),
        )
    }
}

/** Przycisk w kształcie pastylki; zaznaczony pilotem dostaje gradient z logo. */
@Composable
fun Pill(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    active: Boolean = false,
    leading: (@Composable () -> Unit)? = null,
) {
    Surface(
        onClick = onClick,
        modifier = modifier,
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(50)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (active) Wmv.violet.copy(alpha = .55f) else Wmv.navy2.copy(alpha = .85f),
            contentColor = Wmv.text,
            focusedContainerColor = Wmv.violet,
            focusedContentColor = Color.White,
        ),
        border = ClickableSurfaceDefaults.border(
            border = Border(BorderStroke(1.dp, Wmv.navy3)),
            focusedBorder = Border(BorderStroke(2.dp, Wmv.cyan)),
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.06f),
    ) {
        Row(Modifier.padding(horizontal = 18.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (leading != null) {
                leading()
                Spacer(Modifier.width(10.dp))
            }
            Text(text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier = modifier.padding(bottom = 8.dp), fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
}

/** Komunikat na dole ekranu (zamiast Toast – większy i czytelny z kanapy). */
@Composable
fun MessageBar(text: String?) {
    if (text == null) return
    Box(Modifier.fillMaxSize().padding(bottom = 40.dp), contentAlignment = Alignment.BottomCenter) {
        Text(
            text,
            modifier = Modifier
                .background(Wmv.navy2.copy(alpha = .96f), RoundedCornerShape(16.dp))
                .padding(horizontal = 28.dp, vertical = 16.dp),
            fontSize = 18.sp,
            color = Wmv.text,
        )
    }
}

/** Okno wyboru z listy (region, język) – strzałki chodzą tylko po nim, Wstecz zamyka. */
@Composable
fun <T> OptionDialog(
    title: String,
    options: List<Pair<T, String>>,
    selected: T,
    onPick: (T) -> Unit,
    onDismiss: () -> Unit,
) {
    val first = remember { FocusRequester() }
    val selIdx = remember(options, selected) { options.indexOfFirst { it.first == selected }.coerceAtLeast(0) }
    val listState = androidx.compose.foundation.lazy.rememberLazyListState(initialFirstVisibleItemIndex = selIdx)
    Dialog(onDismissRequest = onDismiss) {
        Column(
            Modifier
                .background(Wmv.navy, RoundedCornerShape(24.dp))
                .padding(28.dp)
                .width(520.dp),
        ) {
            Text(title, fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
            Spacer(Modifier.size(16.dp))
            LazyColumn(state = listState, verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                items(options.size, key = { options[it].first.toString() }) { idx ->
                    val (value, label) = options[idx]
                    val isSel = value == selected
                    Pill(
                        text = (if (isSel) "✓  " else "") + label,
                        onClick = { onPick(value); onDismiss() },
                        active = isSel,
                        modifier = Modifier.fillMaxWidth().then(if (idx == selIdx) Modifier.focusRequester(first) else Modifier),
                    )
                }
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

/**
 * Pole tekstowe na TV: gdy klawiatura ekranowa jest schowana, strzałki pilota przenoszą fokus
 * do sąsiednich elementów zamiast przesuwać kursor w tekście (inaczej nie da się wyjść z pola).
 */
@Composable
fun Modifier.tvTextField(): Modifier {
    val focus = androidx.compose.ui.platform.LocalFocusManager.current
    return onPreviewKeyEvent { e ->
        if (e.type != androidx.compose.ui.input.key.KeyEventType.KeyDown) return@onPreviewKeyEvent false
        val dir = when (e.key) {
            androidx.compose.ui.input.key.Key.DirectionUp -> androidx.compose.ui.focus.FocusDirection.Up
            androidx.compose.ui.input.key.Key.DirectionDown -> androidx.compose.ui.focus.FocusDirection.Down
            androidx.compose.ui.input.key.Key.DirectionLeft -> androidx.compose.ui.focus.FocusDirection.Left
            androidx.compose.ui.input.key.Key.DirectionRight -> androidx.compose.ui.focus.FocusDirection.Right
            else -> return@onPreviewKeyEvent false
        }
        focus.moveFocus(dir)
    }
}

private data class NavTab(val screen: app.watchmevod.core.Screen, val label: String, val icon: androidx.compose.ui.graphics.vector.ImageVector)

@Composable
private fun navTabs() = listOf(
    NavTab(app.watchmevod.core.Screen.START, tr("Start"), androidx.compose.material.icons.Icons.Filled.Home),
    NavTab(app.watchmevod.core.Screen.TONIGHT, tr("Tonight"), androidx.compose.material.icons.Icons.Filled.Casino),
    NavTab(app.watchmevod.core.Screen.SEARCH, tr("Search"), androidx.compose.material.icons.Icons.Filled.Search),
    NavTab(app.watchmevod.core.Screen.SETTINGS, tr("Settings"), androidx.compose.material.icons.Icons.Filled.Settings),
)

/**
 * Górny pasek jak w wersji na komputer: logo po lewej, na środku pastylka z zakładkami.
 * Aktywna zakładka ma gradient z logo; wejście pilotem do pastylki trafia na aktywną zakładkę.
 */
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable
fun TopBar(current: app.watchmevod.core.Screen, onNav: (app.watchmevod.core.Screen) -> Unit, modifier: Modifier = Modifier) {
    val active = remember { FocusRequester() }
    // Pastylka na środku ekranu, ale nigdy bliżej logo niż 32 dp (dłuższe polskie nazwy zakładek).
    androidx.compose.ui.layout.Layout(
        modifier = modifier.fillMaxWidth(),
        content = {
        Brand()
        Row(
            Modifier
                .background(Wmv.navy.copy(alpha = .6f), RoundedCornerShape(50))
                .border(1.dp, Color(0x1F8CAAEB), RoundedCornerShape(50))
                .padding(5.dp)
                // Wejście pilotem z dowolnego kierunku trafia na aktywną zakładkę (jak na komputerze).
                .focusProperties { onEnter = { active.requestFocus() } }
                .focusGroup(),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            for (t in navTabs()) {
                val on = t.screen == current
                Surface(
                    onClick = { if (!on) onNav(t.screen) },
                    modifier = if (on) Modifier.focusRequester(active) else Modifier,
                    shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(50)),
                    colors = ClickableSurfaceDefaults.colors(
                        containerColor = Color.Transparent, contentColor = Color(0xFFCFD6E6),
                        focusedContainerColor = Color(0x1A7896DC), focusedContentColor = Color.White,
                    ),
                    border = ClickableSurfaceDefaults.border(focusedBorder = Border(BorderStroke(2.dp, Color.White))),
                    scale = ClickableSurfaceDefaults.scale(focusedScale = 1.06f),
                ) {
                    Row(
                        Modifier
                            .background(if (on) Wmv.gradSoft else SolidColor(Color.Transparent), RoundedCornerShape(50))
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        androidx.tv.material3.Icon(t.icon, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(7.dp))
                        Text(t.label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = if (on) Color.White else Color.Unspecified)
                    }
                }
            }
        }
        },
    ) { measurables, constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val brand = measurables[0].measure(loose)
        val gap = 32.dp.roundToPx()
        val pill = measurables[1].measure(loose.copy(maxWidth = (constraints.maxWidth - brand.width - gap).coerceAtLeast(0)))
        val width = constraints.maxWidth
        val height = maxOf(brand.height, pill.height)
        layout(width, height) {
            brand.placeRelative(0, (height - brand.height) / 2)
            val centered = (width - pill.width) / 2
            pill.placeRelative(maxOf(centered, brand.width + gap), (height - pill.height) / 2)
        }
    }
}
