// SPDX-License-Identifier: GPL-3.0-or-later
package app.watchmevod.phone.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.watchmevod.core.UiState
import app.watchmevod.core.data.Service
import app.watchmevod.core.tr

/** Zapis strony: (id albo null dla nowej, nazwa, adres) → komunikat błędu albo null. */
typealias SaveSite = (String?, String, String) -> String?

/** Kafelek „+”: dodaje własną stronę. */
@Composable
fun AddSiteTile(onClick: () -> Unit) {
    Column(
        Modifier
            .clip(RoundedCornerShape(18.dp))
            .border(1.5.dp, Wmv.muted.copy(alpha = .45f), RoundedCornerShape(18.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 14.dp, horizontal = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.size(48.dp).background(Wmv.navy3, RoundedCornerShape(14.dp)), contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.Add, null, Modifier.size(28.dp), tint = Wmv.text)
        }
        Gap(8)
        Text(tr("Add website"), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Wmv.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(tr("your own link"), fontSize = 10.sp, color = Wmv.muted, maxLines = 1)
    }
}

/**
 * Okno strony: adres i nazwa (nazwa opcjonalna). [site] = null → nowa strona.
 * [shared] = true → strony są na serwerze synchronizacji (wspólne), false → tylko na tym telefonie.
 */
@Composable
fun SiteDialog(site: Service?, shared: Boolean, onSave: SaveSite, onRemove: (String) -> Unit, onDismiss: () -> Unit) {
    var address by rememberSaveable { mutableStateOf(site?.home.orEmpty()) }
    var name by rememberSaveable { mutableStateOf(site?.name.orEmpty()) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val colors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = Wmv.cyan, unfocusedBorderColor = Wmv.navy3, cursorColor = Wmv.cyan,
        focusedContainerColor = Wmv.navy3.copy(alpha = .5f), unfocusedContainerColor = Wmv.navy3.copy(alpha = .35f),
    )
    val save = {
        error = onSave(site?.id, name, address)
        if (error == null) onDismiss()
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Wmv.navy2,
        title = { Text(if (site == null) tr("Add website") else tr("Edit website"), fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    if (shared) tr("Any website with your own link. It shows up among your platforms here, on the computer, on the TV and in the browser version.")
                    else tr("Any website with your own link. It shows up among your platforms.") + " " +
                        tr("Saved only on this device. When you connect to a sync server, they move there and are shared with your other devices."),
                    fontSize = 13.sp, color = Wmv.muted,
                )
                OutlinedTextField(
                    value = address, onValueChange = { address = it; error = null },
                    modifier = Modifier.fillMaxWidth(), singleLine = true,
                    label = { Text(tr("Website address")) }, placeholder = { Text("arte.tv") },
                    shape = RoundedCornerShape(14.dp), colors = colors,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
                )
                OutlinedTextField(
                    value = name, onValueChange = { name = it.take(40) },
                    modifier = Modifier.fillMaxWidth(), singleLine = true,
                    label = { Text(tr("Name (optional)")) },
                    shape = RoundedCornerShape(14.dp), colors = colors,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                )
                error?.let { Text(it, fontSize = 13.sp, color = Color(0xFFFF6B8B)) }
            }
        },
        confirmButton = {
            Button(onClick = save, colors = ButtonDefaults.buttonColors(containerColor = Wmv.violet)) { Text(tr("Save")) }
        },
        dismissButton = {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (site != null) TextButton(onClick = { onRemove(site.id); onDismiss() }) { Text(tr("Remove"), color = Color(0xFFFF6B8B)) }
                TextButton(onClick = onDismiss) { Text(tr("Cancel")) }
            }
        },
    )
}

/** Karta w Ustawieniach: lista własnych stron z edycją. */
@Composable
fun SitesCard(state: UiState, shared: Boolean, onSave: SaveSite, onRemove: (String) -> Unit) {
    var editing by rememberSaveable { mutableStateOf<String?>(null) } // id, „new” albo null
    val sites = state.services.filter { it.custom }
    CardBox {
        SectionTitle(tr("Your websites"))
        Text(
            tr("Your own links (e.g. a TV station’s website), next to the services. On the phone they open in the web browser."),
            fontSize = 13.sp, color = Wmv.muted,
        )
        if (state.cloud == null) Text(
            tr("Saved only on this device. When you connect to a sync server, they move there and are shared with your other devices."),
            fontSize = 13.sp, color = Wmv.muted,
        )
        for (s in sites) {
            Row(Modifier.fillMaxWidth().clickable(enabled = !s.fromPc) { editing = s.id }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                ServiceLogo(s, state, 32.dp)
                Column(Modifier.weight(1f).padding(start = 10.dp)) {
                    Text(s.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Wmv.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(s.home.orEmpty(), fontSize = 12.sp, color = Wmv.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (s.fromPc) Text(tr("From the computer"), fontSize = 13.sp, color = Wmv.muted)
                else Text(tr("Edit"), fontSize = 13.sp, color = Wmv.cyan)
            }
        }
        OutlinedButton(onClick = { editing = "new" }) {
            Icon(Icons.Filled.Add, null, Modifier.size(18.dp))
            Text(" " + tr("Add website"))
        }
    }
    editing?.let { id ->
        SiteDialog(sites.firstOrNull { it.id == id }, shared, onSave, onRemove) { editing = null }
    }
}
