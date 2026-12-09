package com.kuzgun.browser.ui

// The full-screen settings: search engine, vault and biometric lock, cookies and site data,
// theme, language, this phone's switches and updates. Also the "new version" card.

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.UpdateState
import com.kuzgun.browser.device.DevicePrefs
import com.kuzgun.browser.model.Input
import com.kuzgun.browser.model.Lang
import com.kuzgun.browser.model.Settings
import com.kuzgun.browser.model.tx

class SettingsActions(
    val close: () -> Unit,
    val chooseEngine: (String) -> Unit,
    val chooseLanguage: (String) -> Unit,
    val saveSettings: (Settings) -> Unit,
    val lock: () -> Unit,
    val forgetBiometric: () -> Unit,
    val clearSiteData: () -> Unit,
    val theme: () -> Unit,
    val sync: () -> Unit,
    val drop: () -> Unit,
    val amoled: (Boolean) -> Unit,
    val launcherVisible: () -> Boolean,
    val setLauncherVisible: (Boolean) -> Unit,
    val dataSaver: (Boolean) -> Unit,
    val shake: (Boolean) -> Unit,
    val screenshots: (Boolean) -> Unit,
    val defaultBrowser: () -> Unit,
    val checkUpdate: () -> Unit,
)

@Composable
fun SettingsScreen(
    prefs: DevicePrefs,
    settings: Settings?,
    biometric: Boolean,
    version: String,
    update: UpdateState,
    actions: SettingsActions,
) {
    BackHandler(onBack = actions.close)
    var engine by remember { mutableStateOf(Input.engine(prefs.searchEngine).id) }
    var language by remember { mutableStateOf(prefs.language) }
    var saver by remember { mutableStateOf(prefs.dataSaver) }
    var shake by remember { mutableStateOf(prefs.shakeToShred) }
    var playback by remember { mutableStateOf(prefs.backgroundPlayback) }
    var beta by remember { mutableStateOf(prefs.betaChannel) }
    var shots by remember { mutableStateOf(prefs.allowScreenshots) }
    var amoled by remember { mutableStateOf(prefs.amoledNight) }
    var iconHidden by remember { mutableStateOf(!actions.launcherVisible()) }
    var askHide by remember { mutableStateOf(false) }
    var stored by remember { mutableStateOf(biometric) }

    if (askHide) {
        AlertDialog(
            onDismissRequest = { askHide = false },
            title = { Text(tx("Uygulama simgesi gizlensin mi?")) },
            text = { Text(tx("KUZGUN başlatıcıdan kalkar. Açmak için Ayarlar > Uygulamalar > KUZGUN’u, bir bağlantıya dokunurken KUZGUN’u ya da paylaşım menüsünü kullanın. Simgeyi buradan geri getirebilirsiniz.")) },
            confirmButton = { TextButton(onClick = { askHide = false; actions.setLauncherVisible(false); iconHidden = true }) { Text(tx("Gizle")) } },
            dismissButton = { TextButton(onClick = { askHide = false }) { Text(tx("Vazgeç")) } },
        )
    }
    Column(Modifier.fillMaxSize().background(Kz.Black).systemBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            ToolButton(Icons.AutoMirrored.Filled.ArrowBack, tx("Geri"), tint = Kz.Ink, onClick = actions.close)
            Text(tx("Ayarlar"), color = Kz.Ink, fontSize = 20.sp, modifier = Modifier.semantics { heading() })
        }
        HorizontalDivider(color = Kz.Line)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp)) {
            Section(tx("Arama"))
            Text(tx("Adres çubuğuna yazdığınız arama bu motorla yapılır."), color = Kz.InkDim, fontSize = 12.sp)
            Input.ENGINES.forEach { e ->
                Choice(e.name, engine == e.id) { engine = e.id; actions.chooseEngine(e.id) }
            }

            Section(tx("Gizlilik ve kasa"))
            if (settings != null) {
                SwitchRow(
                    tx("Üçüncü taraf çerezleri engelle"), settings.blockThirdPartyCookies,
                    { actions.saveSettings(settings.copy(blockThirdPartyCookies = it)) },
                )
            }
            if (stored) {
                Entry(tx("Biyometrik kilit"), tx("Açık: kasa parmak izi veya yüzle açılır. Kapatmak için dokunun.")) { actions.forgetBiometric(); stored = false }
            } else {
                Entry(tx("Biyometrik kilit"), tx("Kapalı. Kasayı parolayla açarken ‘Bundan sonra parmak izi veya yüzle aç’ kutusunu işaretleyin."), enabled = false) {}
            }
            Toggle(
                tx("Ekran görüntüsüne izin ver"),
                tx("Kapalıyken ekran görüntüsü, ekran kaydı ve son uygulamalar önizlemesi engellenir. Açıkken kasadaki ve sayfalardaki her şey yakalanabilir."),
                shots,
            ) { shots = it; actions.screenshots(it) }
            Entry(tx("Kasayı kilitle"), tx("Sekmeler kapanır; kasa yeniden açılana kadar hiçbir şey görünmez.")) { actions.lock() }
            Entry(tx("Çerezleri ve site verilerini temizle"), tx("Giriş yaptığınız siteler sizi unutur.")) { actions.clearSiteData() }

            Section(tx("Görünüm"))
            Entry(tx("Tema Stüdyosu")) { actions.theme() }
            Toggle(tx("AMOLED gece modu"), tx("Sayfalar koyu biçimiyle açılır; zaten koyu olan arka planlar saf siyah olur. Açık sayfaların renkleri çevrilmez."), amoled) { amoled = it; actions.amoled(it) }
            Text(tx("Dil"), color = Kz.Ink, fontSize = 15.sp, modifier = Modifier.padding(top = 8.dp))
            Choice(tx("Telefonun dili"), language.isEmpty()) { language = ""; actions.chooseLanguage("") }
            Lang.CHOICES.forEach { (code, name) ->
                Choice(name, language == code) { language = code; actions.chooseLanguage(code) }
            }

            Section(tx("Cihaz"))
            Entry(tx("Cihaz Eşitleme"), tx("Yer imlerini ve parolaları aynı ağdaki bilgisayarınızla eşitleyin.")) { actions.sync() }
            Entry(tx("KUZGUN Drop"), tx("Sekmeyi, metni, fotoğrafı veya dosyayı aynı ağdaki bilgisayarınıza gönderin; bilgisayardan geleni alın.")) { actions.drop() }
            Toggle(tx("Veri tasarrufu"), tx("Resim, video ve yazı tipleri indirilmez."), saver) { saver = it; actions.dataSaver(it) }
            Toggle(tx("Sallayarak imha"), tx("Telefonu iki kez sallayınca gizli sekmeler ve site verileri silinir."), shake) { shake = it; actions.shake(it) }
            Toggle(tx("Arka planda oynat"), tx("Ekran kapalıyken ses sürer; video yüzen pencereye geçer."), playback) { playback = it; prefs.backgroundPlayback = it }
            Entry(tx("Varsayılan tarayıcı yap")) { actions.defaultBrowser() }
            Toggle(tx("Uygulama simgesini gizle"), tx("Başlatıcıda KUZGUN simgesi görünmez. Yine de Ayarlar > Uygulamalar’dan, bir bağlantıyı açarken ya da paylaşım menüsünden açılır."), iconHidden) {
                if (it) askHide = true else { actions.setLauncherVisible(true); iconHidden = false }
            }

            Section(tx("Güncellemeler"))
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
private fun Section(title: String) {
    Text(
        title, color = LocalKz.current.accent, fontSize = 13.sp,
        modifier = Modifier.padding(top = 20.dp, bottom = 4.dp).semantics { heading() },
    )
}

@Composable
private fun Choice(label: String, selected: Boolean, onSelect: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(selected = selected, role = Role.RadioButton, onClick = onSelect),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(selected = selected, onClick = null, colors = RadioButtonDefaults.colors(selectedColor = LocalKz.current.accent))
        Text(label, color = Kz.Ink, fontSize = 15.sp, modifier = Modifier.padding(start = 12.dp))
    }
}

@Composable
private fun Entry(title: String, detail: String? = null, enabled: Boolean = true, onClick: () -> Unit) {
    Column(Modifier.fillMaxWidth().heightIn(min = 52.dp).let { if (enabled) it.clickable(onClick = onClick) else it }.padding(vertical = 8.dp)) {
        Text(title, color = if (enabled) Kz.Ink else Kz.InkDim, fontSize = 15.sp)
        detail?.let { Text(it, color = Kz.InkDim, fontSize = 12.sp) }
    }
}

@Composable
private fun Toggle(title: String, detail: String?, on: Boolean, change: (Boolean) -> Unit) = SwitchRow(title, on, change, detail)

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
