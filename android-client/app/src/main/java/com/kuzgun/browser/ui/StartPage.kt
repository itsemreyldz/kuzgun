package com.kuzgun.browser.ui

import com.kuzgun.browser.model.tx
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.KuzgunViewModel
import com.kuzgun.browser.UiState
import com.kuzgun.browser.model.Input
import com.kuzgun.browser.model.Tab

/** New-tab surface: live shield numbers, search, settings, bookmarks. */
@Composable
fun StartPage(vm: KuzgunViewModel, state: UiState, tab: Tab) {
    var query by rememberSaveable { mutableStateOf("") }
    var bmTitle by rememberSaveable { mutableStateOf("") }
    var bmUrl by rememberSaveable { mutableStateOf("") }
    val vault = state.vault
    val s = state.stats

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                modifier = Modifier.fillMaxWidth(),
                singleLine = true,
                label = { Text(tx("Ara veya adres gir")) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
                keyboardActions = KeyboardActions(onGo = { vm.navigate(query); query = "" }),
            )
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val rules = (s?.rules ?: 0u).toString()
                val version = s?.listVersion?.let { " • v$it" } ?: ""
                Mono((if (s?.enabled == false) tx("KALKAN • KAPALI • %s KURAL", rules) else tx("KALKAN • AKTİF • %s KURAL", rules)) + version)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Tile(tx("ENGELLENEN"), "${s?.blockedTotal ?: 0uL}", LocalKz.current.accent, Modifier.weight(1f))
                    Tile(tx("İZLEYİCİ"), "${s?.trackers ?: 0uL}", LocalKz.current.ghost, Modifier.weight(1f))
                    Tile(tx("REKLAM"), "${s?.ads ?: 0uL}", LocalKz.current.ghost, Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Tile(tx("PARMAK İZİ"), "${s?.fingerprints ?: 0uL}", LocalKz.current.ghost, Modifier.weight(1f))
                    Tile(tx("ÇEREZ"), "${s?.cookies ?: 0uL}", LocalKz.current.ghost, Modifier.weight(1f))
                    Tile(tx("ZARARLI"), "${s?.malware ?: 0uL}", LocalKz.current.ghost, Modifier.weight(1f))
                }
            }
        }
        if (vault != null) {
            item {
                Glass(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
                        SwitchRow("Kalkan", vault.settings.shieldEnabled, { vm.saveSettings(vault.settings.copy(shieldEnabled = it)) })
                        HorizontalDivider(color = Kz.Line)
                        SwitchRow(
                            tx("Otomatik güncelleme"),
                            vault.settings.autoUpdate,
                            { vm.saveSettings(vault.settings.copy(autoUpdate = it)) },
                            tx("İmzalı filtre listesi"),
                        )
                        HorizontalDivider(color = Kz.Line)
                        OutlinedButton(
                            onClick = vm::checkFilters,
                            modifier = Modifier.padding(vertical = 8.dp).heightIn(min = 48.dp),
                        ) { Text(tx("Filtre listesini şimdi güncelle")) }
                    }
                }
            }
            item { Mono(tx("YER İMLERİ")) }
            if (vault.bookmarks.isEmpty()) {
                item { Text(tx("Henüz yer imi yok. Aşağıdan ekleyin; kasanızda şifreli saklanır."), color = Kz.InkDim, fontSize = 14.sp) }
            }
            items(vault.bookmarks, key = { it.id }) { b ->
                Glass(Modifier.fillMaxWidth()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(
                            Modifier.weight(1f).heightIn(min = 56.dp).clickable { vm.navigate(b.url) }.padding(horizontal = 16.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.Center,
                        ) {
                            Text(b.title, color = Kz.Ink, maxLines = 1)
                            Mono(Input.titleFor(b.url))
                        }
                        IconButton(onClick = { vm.removeBookmark(b) }, modifier = Modifier.heightIn(min = 48.dp)) {
                            Icon(Icons.Default.Close, contentDescription = tx("%s yer imini sil", b.title), tint = Kz.InkDim)
                        }
                    }
                }
            }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(bmTitle, { bmTitle = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(tx("Başlık")) })
                    OutlinedTextField(
                        bmUrl, { bmUrl = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(tx("Adres (https://…)")) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false),
                    )
                    Button(
                        onClick = { vm.addBookmark(bmTitle, bmUrl); bmTitle = ""; bmUrl = "" },
                        enabled = bmUrl.isNotBlank(),
                        modifier = Modifier.heightIn(min = 48.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = LocalKz.current.accent, contentColor = Kz.Black),
                    ) { Text(tx("Yer imi ekle")) }
                }
            }
        }
    }
}

@Composable
private fun Tile(label: String, value: String, tone: androidx.compose.ui.graphics.Color, modifier: Modifier) {
    Glass(modifier) {
        Column(Modifier.padding(12.dp)) {
            Mono(label)
            Text(value, color = tone, fontSize = 24.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace)
        }
    }
}
