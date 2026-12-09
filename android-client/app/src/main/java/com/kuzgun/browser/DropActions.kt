package com.kuzgun.browser

// KUZGUN Drop from the phone: one link to the user's computer for sending a tab, text or a file, and for
// deciding on what the computer sent. The protocol and the file writing are in the core (core-vault `droplink`).

import androidx.lifecycle.viewModelScope
import com.kuzgun.browser.device.DropFiles
import com.kuzgun.browser.model.DropLogic
import com.kuzgun.browser.model.tx
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import uniffi.core_vault.DropEvent
import uniffi.core_vault.KuzgunException

enum class FileStage { Offered, Receiving, Done, Failed }

/** Something the computer sent, waiting for the user. */
sealed interface Arrived {
    val key: Long

    data class Tab(override val key: Long, val url: String, val title: String) : Arrived
    data class Text(override val key: Long, val text: String) : Arrived
    data class Incoming(override val key: Long, val id: ULong, val name: String, val size: Long, val stage: FileStage, val where: String? = null) : Arrived
}

/** What was shared from another app before the link was up; it goes the moment it is. */
sealed interface Waiting {
    data class Page(val url: String) : Waiting
    data class Words(val text: String) : Waiting
    data class Upload(val file: File, val name: String) : Waiting
}

data class DropUi(
    val connected: Boolean = false,
    val working: Boolean = false,
    val notice: String? = null,
    val failed: Boolean = false,
    val items: List<Arrived> = emptyList(),
    val waiting: Waiting? = null,
)

fun KuzgunViewModel.openDrop(waiting: Waiting? = null) {
    _state.update { s -> s.copy(drop = s.drop?.let { d -> if (waiting != null) d.copy(waiting = waiting) else d } ?: DropUi(waiting = waiting), settings = false, menu = false) }
    if (waiting != null) {
        if (dropLink != null) sendWaiting() else _state.update { s -> s.drop?.let { s.copy(drop = it.copy(notice = tx("Önce bilgisayarın köprü QR kodunu okutun."))) } ?: s }
    }
}

fun KuzgunViewModel.closeDrop() {
    dropLink?.hangUp()
    dropLink = null
    DropFiles.clear(getApplication())
    _state.update { it.copy(drop = null) }
}

private fun KuzgunViewModel.say(text: String, failed: Boolean = false) = _state.update { s -> s.drop?.let { s.copy(drop = it.copy(notice = text, failed = failed, working = false)) } ?: s }

private fun KuzgunViewModel.problem(e: KuzgunException.Failed) = say(Errors.text(e.code, e.detail), failed = true)

/** Joins the bridge the computer is hosting: its `kuzgun-mesh://` link, or `ip:port` and the typed code. */
fun KuzgunViewModel.connectDrop(target: String, code: String) {
    dropLink?.hangUp()
    dropLink = null
    _state.update { s -> s.copy(drop = (s.drop ?: DropUi()).copy(working = true, notice = null, failed = false, connected = false), settings = false) }
    viewModelScope.launch {
        try {
            val link = withContext(Dispatchers.IO) { core.dropJoin(target.trim(), code.trim()) }
            dropLink = link
            _state.update { s -> s.drop?.let { s.copy(drop = it.copy(connected = true, working = false, notice = tx("Bilgisayara bağlandı."), failed = false)) } ?: s }
            sendWaiting()
            pump(link)
        } catch (e: KuzgunException.Failed) {
            problem(e)
        }
    }
}

/** Waits for what the computer sends. It blocks inside the core until something arrives, so nothing ticks while it is quiet. */
private suspend fun KuzgunViewModel.pump(link: uniffi.core_vault.DropLink) {
    var key = 0L
    while (true) {
        val event = withContext(Dispatchers.IO) { link.next(60_000uL) } ?: continue
        key++
        when (event) {
            is DropEvent.Tab -> add(Arrived.Tab(key, event.url, event.title))
            is DropEvent.Text -> add(Arrived.Text(key, event.text))
            is DropEvent.File -> add(Arrived.Incoming(key, event.id, event.name, event.size.toLong(), FileStage.Offered))
            is DropEvent.FileDone -> finishFile(event.id, event.path)
            is DropEvent.FileFailed -> changeFile(event.id) { it.copy(stage = FileStage.Failed) }
            DropEvent.Closed -> {
                if (dropLink === link) dropLink = null
                _state.update { s -> s.drop?.let { s.copy(drop = it.copy(connected = false, notice = tx("Bağlantı kapandı."))) } ?: s }
                return
            }
        }
    }
}

private fun KuzgunViewModel.add(item: Arrived) = _state.update { s -> s.drop?.let { s.copy(drop = it.copy(items = (it.items + item).takeLast(20))) } ?: s }

private fun KuzgunViewModel.changeFile(id: ULong, change: (Arrived.Incoming) -> Arrived.Incoming) = _state.update { s ->
    s.drop?.let { d -> s.copy(drop = d.copy(items = d.items.map { if (it is Arrived.Incoming && it.id == id) change(it) else it })) } ?: s
}

private suspend fun KuzgunViewModel.finishFile(id: ULong, path: String) {
    val item = state.value.drop?.items?.firstOrNull { it is Arrived.Incoming && it.id == id } as? Arrived.Incoming ?: return
    val saved = withContext(Dispatchers.IO) { runCatching { DropFiles.saveToDownloads(getApplication(), File(path), item.name) }.getOrNull() }
    changeFile(id) { if (saved != null) it.copy(stage = FileStage.Done, where = saved) else it.copy(stage = FileStage.Failed) }
}

fun KuzgunViewModel.dismissDrop(item: Arrived) {
    if (item is Arrived.Incoming && item.stage == FileStage.Offered) {
        viewModelScope.launch { runCatching { withContext(Dispatchers.IO) { dropLink?.answerFile(item.id, false, "") } } }
    }
    _state.update { s -> s.drop?.let { d -> s.copy(drop = d.copy(items = d.items.filterNot { it.key == item.key })) } ?: s }
}

fun KuzgunViewModel.acceptDropFile(item: Arrived.Incoming) {
    val link = dropLink ?: return
    changeFile(item.id) { it.copy(stage = FileStage.Receiving) }
    viewModelScope.launch {
        try {
            withContext(Dispatchers.IO) { link.answerFile(item.id, true, DropFiles.incoming(getApplication()).path) }
        } catch (e: KuzgunException.Failed) {
            changeFile(item.id) { it.copy(stage = FileStage.Failed) }
            problem(e)
        }
    }
}

/** Opens what the computer sent as a tab of its own. */
fun KuzgunViewModel.openDropTab(item: Arrived.Tab) {
    dismissDrop(item)
    closeDrop()
    openExternal(item.url)
}

fun KuzgunViewModel.copyDropText(item: Arrived.Text, copy: (String) -> Unit) {
    copy(item.text)
    toast(tx("Panoya kopyalandı."))
    dismissDrop(item)
}

fun KuzgunViewModel.sendDropTab(url: String) = send { it.sendTab(url, state.value.activeTab?.title.orEmpty()) }

fun KuzgunViewModel.sendDropText(text: String) = send(done = tx("Metin gönderildi.")) { it.sendText(text) }

fun KuzgunViewModel.sendDropFile(file: File, name: String) = send(done = tx("Gönderildi: %s", name), waitingFor = true) { it.sendFile(file.path, name) }

private fun KuzgunViewModel.send(done: String = tx("Sekme bilgisayara gönderildi."), waitingFor: Boolean = false, job: (uniffi.core_vault.DropLink) -> Unit) {
    val link = dropLink ?: return say(tx("Önce bilgisayarın köprü QR kodunu okutun."), failed = true)
    if (waitingFor) _state.update { s -> s.drop?.let { s.copy(drop = it.copy(working = true, notice = tx("Bilgisayarın onayı bekleniyor…"), failed = false)) } ?: s }
    viewModelScope.launch {
        try {
            withContext(Dispatchers.IO) { job(link) }
            say(done)
        } catch (e: KuzgunException.Failed) {
            problem(e)
        }
    }
}

private fun KuzgunViewModel.sendWaiting() {
    val waiting = state.value.drop?.waiting ?: return
    _state.update { s -> s.drop?.let { s.copy(drop = it.copy(waiting = null)) } ?: s }
    when (waiting) {
        is Waiting.Page -> sendDropTab(waiting.url)
        is Waiting.Words -> sendDropText(waiting.text)
        is Waiting.Upload -> sendDropFile(waiting.file, waiting.name)
    }
}

/** What the camera read, when it was a bridge link of the computer. */
fun KuzgunViewModel.onDropScanned(link: String) {
    _state.update { s -> s.copy(drop = s.drop ?: DropUi(), settings = false) }
    connectDrop(link, "")
}

/** Something another app shared with KUZGUN. */
fun KuzgunViewModel.shared(text: String) {
    when (val shared = DropLogic.shared(text) ?: return) {
        is DropLogic.Shared.Tab -> openDrop(Waiting.Page(shared.url))
        is DropLogic.Shared.Text -> openDrop(Waiting.Words(shared.text))
    }
}

fun KuzgunViewModel.sharedFile(file: File, name: String) = openDrop(Waiting.Upload(file, name))
