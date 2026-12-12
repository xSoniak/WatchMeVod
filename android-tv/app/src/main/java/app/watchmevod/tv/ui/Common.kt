// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.tv.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
        Image(painterResource(R.drawable.logo), contentDescription = null, modifier = Modifier.size(36.dp))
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
    Dialog(onDismissRequest = onDismiss) {
        Column(
            Modifier
                .background(Wmv.navy, RoundedCornerShape(24.dp))
                .padding(28.dp)
                .width(520.dp),
        ) {
            Text(title, fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Wmv.text)
            Spacer(Modifier.size(16.dp))
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                items(options, key = { it.first.toString() }) { (value, label) ->
                    val isSel = value == selected
                    Pill(
                        text = (if (isSel) "✓  " else "") + label,
                        onClick = { onPick(value); onDismiss() },
                        active = isSel,
                        modifier = Modifier.fillMaxWidth().then(if (isSel) Modifier.focusRequester(first) else Modifier),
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
