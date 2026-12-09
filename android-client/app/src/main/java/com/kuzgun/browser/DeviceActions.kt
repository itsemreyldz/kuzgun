package com.kuzgun.browser

// What the phone adds on top of browsing: gestures and voice, shake to shred,
// kept documents, QR codes and updates.

import android.graphics.Bitmap
import androidx.lifecycle.viewModelScope
import com.kuzgun.browser.device.Capture
import com.kuzgun.browser.device.VoiceInput
import com.kuzgun.browser.model.Gestures
import com.kuzgun.browser.model.Input
import com.kuzgun.browser.model.Voice
import com.kuzgun.browser.model.VoiceCommand
import com.kuzgun.browser.model.tx
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import uniffi.core_vault.KuzgunException
import uniffi.core_vault.TabRecord

fun KuzgunViewModel.cycleTab(step: Int) {
    val s = state.value
    Gestures.neighbour(s.tabs.map { it.id }, s.activeTabId, step)?.let(::selectTab)
}

fun KuzgunViewModel.setDeck(open: Boolean) = _state.update { it.copy(deck = open) }

fun KuzgunViewModel.setMenu(open: Boolean) = _state.update { it.copy(menu = open) }

fun KuzgunViewModel.setSettings(open: Boolean) = _state.update { it.copy(settings = open, menu = false) }

fun KuzgunViewModel.clearSiteData() {
    engine.clearSiteData()
    toast(tx("Çerezler ve site verileri silindi."))
}

/** Written the moment KUZGUN leaves the screen: Android may end the app at any time after. */
fun KuzgunViewModel.saveSession() {
    if (state.value.phase != Phase.Unlocked) return
    val open = state.value.tabs.filter { !it.isPrivate && it.url.isNotEmpty() }.map { TabRecord(it.url, it.title) }
    runCatching { core.saveSession(open) }
}

/** Private tabs and everything sites stored are destroyed at once. */
fun KuzgunViewModel.shred() {
    if (state.value.phase != Phase.Unlocked) return
    engine.burn()
    _state.update { s ->
        val tabs = s.tabs.filterNot { it.isPrivate }.ifEmpty { listOf(newTab(false)) }
        s.copy(tabs = tabs, activeTabId = tabs.firstOrNull { it.id == s.activeTabId }?.id ?: tabs.last().id, deck = false)
    }
    toast(tx("Gizli sekmeler ve site verileri silindi."))
}

/**
 * "Destroy and exit": every tab closes, every site's cookies, storage and caches go, the vault locks (the open
 * tabs are saved as an empty page, not as what was open) and the app leaves the recent-apps list too.
 */
fun KuzgunViewModel.destroyAndExit(leave: () -> Unit) {
    if (state.value.phase == Phase.Unlocked) {
        engine.burn()
        state.value.tabs.forEach { engine.close(it.id) }
        engine.silence()
        val blank = newTab(false)
        _state.update { it.copy(tabs = listOf(blank), activeTabId = blank.id, deck = false, menu = false, settings = false) }
        lock()
    }
    leave()
}

fun KuzgunViewModel.listen(voice: VoiceInput) {
    if (!voice.available()) {
        toast(tx("Bu telefonda cihaz içi ses tanıma yok."))
        return
    }
    _state.update { it.copy(listening = true) }
    voice.listen { heard ->
        _state.update { it.copy(listening = false) }
        val command = heard?.let { Voice.parse(it, Locale.getDefault()) }
        if (command == null) toast(tx("Komut anlaşılmadı.")) else run(command)
    }
}

private fun KuzgunViewModel.run(command: VoiceCommand) {
    when (command) {
        VoiceCommand.NewTab -> addTab(false)
        VoiceCommand.PrivateTab -> addTab(true)
        VoiceCommand.CloseTab -> state.value.activeTabId?.let(::closeTab)
        VoiceCommand.Back -> goBack()
        VoiceCommand.Reload -> reload()
        VoiceCommand.Summarize -> summarize()
        VoiceCommand.Lock -> lock()
        is VoiceCommand.Search -> navigate(command.text)
    }
}

// ───────────────────────────── documents ─────────────────────────────

private fun KuzgunViewModel.withDocuments(op: () -> Unit) = viewModelScope.launch {
    try {
        val list = withContext(Dispatchers.IO) {
            op()
            core.documents()
        }
        _state.update { s -> if (s.documents == null) s else s.copy(documents = list) }
    } catch (e: KuzgunException.Failed) {
        toast(Errors.text(e.code, e.detail))
    }
}

fun KuzgunViewModel.openDocuments() {
    viewModelScope.launch {
        val list = withContext(Dispatchers.IO) { runCatching { core.documents() }.getOrNull() }
        _state.update { it.copy(documents = list) }
    }
}

fun KuzgunViewModel.closeDocuments() = _state.update { it.copy(documents = null, reading = null) }

fun KuzgunViewModel.read(id: String, name: String) {
    viewModelScope.launch {
        try {
            val bytes = withContext(Dispatchers.IO) { core.openDocument(id) }
            _state.update { it.copy(reading = OpenDocument(name, bytes)) }
        } catch (e: KuzgunException.Failed) {
            toast(Errors.text(e.code, e.detail))
        }
    }
}

fun KuzgunViewModel.closeReading() = _state.update { it.copy(reading = null) }

fun KuzgunViewModel.removeDocument(id: String) = withDocuments { core.removeDocument(id) }

private fun stamp() = SimpleDateFormat("yyyy-MM-dd HH.mm", Locale.US).format(Date())

private fun fileName(title: String) = title.filter { it.isLetterOrDigit() || it in " -_." }.trim().take(80).ifEmpty { "sayfa" }

/** "Çevrimdışı Kaydet": the page with its pictures, as a PDF inside the vault. */
fun KuzgunViewModel.saveOffline() {
    val tab = state.value.activeTab
    val pending = tab?.takeIf { it.url.isNotEmpty() }?.let { engine.savePdf(it.id) }
    if (tab == null || pending == null) {
        toast(tx("Kaydedilecek bir sayfa açık değil."))
        return
    }
    toast(tx("Sayfa kaydediliyor…"))
    pending.accept(
        { stream ->
            viewModelScope.launch {
                try {
                    withContext(Dispatchers.IO) {
                        val bytes = stream!!.use { it.readBytes() }
                        core.addDocument("${fileName(tab.title)}.pdf", "application/pdf", bytes)
                    }
                    toast(tx("Sayfa çevrimdışı okumak için kasaya kaydedildi."))
                } catch (e: Exception) {
                    toast(tx("Sayfa kaydedilemedi."))
                }
            }
        },
        { toast(tx("Sayfa kaydedilemedi.")) },
    )
}

/** A photographed page becomes an encrypted PDF. */
fun KuzgunViewModel.keepScan(picture: Bitmap) {
    viewModelScope.launch {
        try {
            withContext(Dispatchers.IO) { core.addDocument("${tx("Tarama")} ${stamp()}.pdf", "application/pdf", Capture.pdf(picture)) }
            toast(tx("Belge şifreli olarak kaydedildi."))
            if (state.value.documents != null) openDocuments()
        } catch (e: KuzgunException.Failed) {
            toast(Errors.text(e.code, e.detail))
        }
    }
}

/** A QR code is shown before anything opens: the user decides. */
fun KuzgunViewModel.readQr(picture: Bitmap) {
    viewModelScope.launch {
        val text = withContext(Dispatchers.Default) { Capture.qr(picture) }
        if (text == null) toast(tx("Fotoğrafta QR kodu bulunamadı.")) else _state.update { it.copy(scanned = text.take(2000)) }
    }
}

fun KuzgunViewModel.answerScan(open: Boolean) {
    val text = state.value.scanned
    _state.update { it.copy(scanned = null) }
    if (open && text != null) Input.normalize(text)?.let(::navigate)
}

// ───────────────────────────── updates ─────────────────────────────

/** [asked] by the user: then "up to date" and failures are said too. */
fun KuzgunViewModel.checkUpdate(asked: Boolean) {
    if (state.value.update is UpdateState.Checking || state.value.update is UpdateState.Downloading) return
    if (asked) _state.update { it.copy(update = UpdateState.Checking) }
    viewModelScope.launch {
        val next = try {
            val found = withContext(Dispatchers.IO) { updates.check(prefs.betaChannel) }
            if (found != null) UpdateState.Available(found) else if (asked) UpdateState.Current else UpdateState.Idle
        } catch (_: Exception) {
            if (asked) UpdateState.Failed(tx("Güncelleme denetlenemedi. Bağlantınızı kontrol edin.")) else UpdateState.Idle
        }
        _state.update { it.copy(update = next) }
    }
}

fun KuzgunViewModel.installUpdate() {
    val release = (state.value.update as? UpdateState.Available)?.release ?: return
    _state.update { it.copy(update = UpdateState.Downloading(release, 0f)) }
    viewModelScope.launch {
        val next = try {
            val file = withContext(Dispatchers.IO) {
                updates.download(release) { part -> _state.update { it.copy(update = UpdateState.Downloading(release, part)) } }
            }
            updates.install(file)
            UpdateState.Available(release)
        } catch (_: SecurityException) {
            UpdateState.Failed(tx("İndirilen paket doğrulanamadı; kurulmadı."))
        } catch (_: Exception) {
            UpdateState.Failed(tx("Güncelleme indirilemedi."))
        }
        _state.update { it.copy(update = next) }
    }
}

fun KuzgunViewModel.dismissUpdate() = _state.update { it.copy(update = UpdateState.Idle) }
