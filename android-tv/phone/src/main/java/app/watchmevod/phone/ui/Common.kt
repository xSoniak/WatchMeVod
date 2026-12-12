// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import app.watchmevod.core.tr
import app.watchmevod.core.trn
import androidx.compose.animation.AnimatedVisibility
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
        Image(painterResource(R.drawable.logo), contentDescription = null, modifier = Modifier.size(30.dp))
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

/** Pastylka nawigacji na dole ekranu – ta sama co na górze w wersji na komputer i TV. */
@Composable
fun NavPill(current: Screen, onNav: (Screen) -> Unit, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(50),
        color = Wmv.navy2,
        border = BorderStroke(1.dp, Color.White.copy(alpha = .1f)),
        shadowElevation = 12.dp,
    ) {
        Row(Modifier.padding(5.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            for ((screen, label, icon) in listOf(
                Triple(Screen.START, tr("Start"), Icons.Filled.Home),
                Triple(Screen.SEARCH, tr("Search"), Icons.Filled.Search),
                Triple(Screen.SETTINGS, tr("Settings"), Icons.Filled.Settings),
            )) {
                val active = screen == current
                Row(
                    Modifier
                        .clip(RoundedCornerShape(50))
                        .then(if (active) Modifier.background(Wmv.gradSoft) else Modifier)
                        .clickable { onNav(screen) }
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(icon, null, Modifier.size(20.dp), tint = if (active) Color.White else Wmv.muted)
                    Spacer(Modifier.width(7.dp))
                    Text(label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = if (active) Color.White else Wmv.muted)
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
    val logo = state.logos[service.id]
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
