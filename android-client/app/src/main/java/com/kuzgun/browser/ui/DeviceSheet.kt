package com.kuzgun.browser.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.UpdateState
import com.kuzgun.browser.device.DevicePrefs
import com.kuzgun.browser.model.tx

class DeviceActionsList(
    val saveOffline: () -> Unit,
    val documents: () -> Unit,
    val theme: () -> Unit,
    val defaultBrowser: () -> Unit,
    val forgetBiometric: () -> Unit,
    val dataSaver: (Boolean) -> Unit,
    val shake: (Boolean) -> Unit,
    val checkUpdate: () -> Unit,
    val close: () -> Unit,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DeviceSheet(prefs: DevicePrefs, biometric: Boolean, version: String, update: UpdateState, actions: DeviceActionsList) {
    var saver by remember { mutableStateOf(prefs.dataSaver) }
    var shake by remember { mutableStateOf(prefs.shakeToShred) }
    var playback by remember { mutableStateOf(prefs.backgroundPlayback) }
    var beta by remember { mutableStateOf(prefs.betaChannel) }
    var stored by remember { mutableStateOf(biometric) }
    ModalBottomSheet(onDismissRequest = actions.close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Kz.Surface) {
        Column(Modifier.padding(horizontal = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Entry(tx("Çevrimdışı Kaydet"), tx("Açık sayfayı resimleriyle kasaya PDF olarak kaydeder.")) { actions.close(); actions.saveOffline() }
            Entry(tx("Belgeler"), tx("Taranan belgeler ve kaydedilen sayfalar")) { actions.close(); actions.documents() }
            Entry(tx("Tema Stüdyosu")) { actions.close(); actions.theme() }
            Entry(tx("Varsayılan tarayıcı yap")) { actions.defaultBrowser() }
            Toggle(tx("Veri tasarrufu"), tx("Resim, video ve yazı tipleri indirilmez."), saver) { saver = it; actions.dataSaver(it) }
            Toggle(tx("Sallayarak imha"), tx("Telefonu iki kez sallayınca gizli sekmeler ve site verileri silinir."), shake) { shake = it; actions.shake(it) }
            Toggle(tx("Arka planda oynat"), tx("Ekran kapalıyken ses sürer; video yüzen pencereye geçer."), playback) { playback = it; prefs.backgroundPlayback = it }
            if (stored) Entry(tx("Biyometriyle açmayı kapat")) { actions.forgetBiometric(); stored = false }
            Toggle(tx("Beta sürümlerini de al"), null, beta) { beta = it; prefs.betaChannel = it }
            Entry(tx("Güncellemeleri Denetle"), tx("Kurulu sürüm: %s", version)) { actions.checkUpdate() }
            when (update) {
                UpdateState.Checking -> Mono(tx("Denetleniyor…"))
                UpdateState.Current -> Mono(tx("KUZGUN güncel."), color = LocalKz.current.accent)
                is UpdateState.Failed -> Mono(update.message, color = LocalKz.current.ghost)
                else -> Unit
            }
        }
    }
}

@Composable
private fun Entry(title: String, detail: String? = null, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().heightIn(min = 52.dp).clickable(onClick = onClick).padding(vertical = 8.dp)) {
        Text(title, color = Kz.Ink, fontSize = 15.sp)
        detail?.let { Text(it, color = Kz.InkDim, fontSize = 12.sp) }
    }
}

@Composable
private fun Toggle(title: String, detail: String?, on: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, color = Kz.Ink, fontSize = 15.sp)
            detail?.let { Text(it, color = Kz.InkDim, fontSize = 12.sp) }
        }
        Switch(checked = on, onCheckedChange = change)
    }
}

/** "A new version is ready": shown above the page until answered. */
@Composable
fun UpdateCard(update: UpdateState, onInstall: () -> Unit, onLater: () -> Unit, modifier: Modifier = Modifier) {
    val release = when (update) {
        is UpdateState.Available -> update.release
        is UpdateState.Downloading -> update.release
        else -> return
    }
    Glass(modifier.padding(12.dp).fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(tx("Yeni Güncelleme Hazır (v%s)", release.version), color = LocalKz.current.accent, fontSize = 16.sp)
            if (release.notes.isNotBlank()) Text(release.notes.take(400), color = Kz.InkDim, fontSize = 13.sp, maxLines = 6)
            if (update is UpdateState.Downloading) {
                LinearProgressIndicator(progress = { update.progress }, modifier = Modifier.fillMaxWidth(), color = LocalKz.current.accent)
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onLater) { Text(tx("Sonra Hatırlat")) }
                    TextButton(onClick = onInstall) { Text(tx("Şimdi Güncelle"), color = LocalKz.current.accent) }
                }
            }
        }
    }
}
