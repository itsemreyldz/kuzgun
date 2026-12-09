package com.kuzgun.browser

// Device sync from the phone: open a pairing window for another device to join, or join one.
// The exchange itself runs in the core (core-vault `sync`); nothing here talks to the network.

import androidx.lifecycle.viewModelScope
import com.kuzgun.browser.model.Qr
import com.kuzgun.browser.model.tx
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import uniffi.core_vault.KuzgunException
import uniffi.core_vault.PairingOffer
import uniffi.core_vault.SyncOutcome

/** The sync screen: the pairing window this phone has open, and how the last exchange went. */
data class SyncUi(
    val offer: PairingOffer? = null,
    val working: Boolean = false,
    val notice: String? = null,
    val failed: Boolean = false,
)

fun KuzgunViewModel.openSync() = _state.update { it.copy(sync = SyncUi(), settings = false) }

/** The door is open only while this screen is. */
fun KuzgunViewModel.closeSync() {
    core.syncHostClose()
    _state.update { it.copy(sync = null) }
}

fun KuzgunViewModel.stopHosting() {
    core.syncHostClose()
    _state.update { s -> s.sync?.let { s.copy(sync = it.copy(offer = null)) } ?: s }
}

/** Wording of what an exchange changed on this phone. */
fun describe(outcome: SyncOutcome): String {
    val parts = buildList {
        if (outcome.bookmarksAdded > 0u) add(tx("%d yer imi eklendi", outcome.bookmarksAdded.toInt()))
        if (outcome.bookmarksUpdated > 0u) add(tx("%d yer imi güncellendi", outcome.bookmarksUpdated.toInt()))
        if (outcome.bookmarksRemoved > 0u) add(tx("%d yer imi silindi", outcome.bookmarksRemoved.toInt()))
        val passwords = outcome.passwordsAdded + outcome.passwordsUpdated + outcome.passwordsRemoved
        if (passwords > 0u) add(tx("%d parola değişti", passwords.toInt()))
        if (outcome.settingsChanged) add(tx("ayarlar güncellendi"))
        if (outcome.themeChanged) add(tx("tema güncellendi"))
        if (outcome.tabs.isNotEmpty()) add(tx("%d açık sekme alındı", outcome.tabs.size))
    }
    return if (parts.isEmpty()) tx("Her şey zaten eşit.") else tx("Eşitlendi. Bu cihazda: %s.", parts.joinToString(", "))
}

private fun KuzgunViewModel.finish(outcome: SyncOutcome) {
    refreshVault()
    // The other device's open pages arrive as tabs; they load when opened.
    outcome.tabs.forEach { addSleepingTab(it.url, it.title) }
    _state.update { it.copy(sync = SyncUi(notice = describe(outcome))) }
}

private fun KuzgunViewModel.failed(e: KuzgunException.Failed) {
    _state.update { it.copy(sync = SyncUi(notice = Errors.text(e.code, e.detail), failed = true)) }
}

/** Opens the pairing window and waits for the other device (up to five minutes). */
fun KuzgunViewModel.hostPairing() {
    viewModelScope.launch {
        try {
            val offer = withContext(Dispatchers.IO) { core.syncHostOpen() }
            _state.update { it.copy(sync = SyncUi(offer = offer)) }
            finish(withContext(Dispatchers.IO) { core.syncHostWait() })
        } catch (e: KuzgunException.Failed) {
            // Closing the window by hand is an answer, not an error.
            if (e.code != "closed") failed(e)
        }
    }
}

/** Joins the pairing window of another device: a `kuzgun-sync://` link, or `ip:port` and the typed code. */
fun KuzgunViewModel.joinDevice(target: String, code: String) {
    core.syncHostClose()
    _state.update { it.copy(sync = SyncUi(working = true)) }
    viewModelScope.launch {
        try {
            finish(withContext(Dispatchers.IO) { core.syncJoin(target.trim(), code.trim()) })
        } catch (e: KuzgunException.Failed) {
            failed(e)
        }
    }
}

fun KuzgunViewModel.openScanner() = _state.update { it.copy(scanner = true) }

fun KuzgunViewModel.closeScanner() = _state.update { it.copy(scanner = false) }

/** What the camera read: a pairing link connects (after the sync screen is up); anything else waits for a yes. */
fun KuzgunViewModel.onScanned(text: String) {
    _state.update { it.copy(scanner = false) }
    val bridge = Qr.dropLink(text)
    if (bridge != null) {
        onDropScanned(bridge)
        return
    }
    val link = Qr.pairingLink(text)
    if (link != null) {
        _state.update { it.copy(sync = it.sync ?: SyncUi(), settings = false) }
        joinDevice(link, "")
    } else {
        _state.update { it.copy(scanned = text.take(2000)) }
    }
}
