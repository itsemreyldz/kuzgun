package com.kuzgun.browser

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.kuzgun.browser.device.ApkUpdate
import com.kuzgun.browser.device.DevicePrefs
import com.kuzgun.browser.device.QuickUnlock
import com.kuzgun.browser.engine.BrowserEngine
import com.kuzgun.browser.model.Bookmark
import com.kuzgun.browser.model.Input
import com.kuzgun.browser.model.Release
import com.kuzgun.browser.model.tx
import com.kuzgun.browser.model.Settings
import com.kuzgun.browser.model.Tab
import com.kuzgun.browser.model.Theme
import com.kuzgun.browser.model.VaultData
import com.kuzgun.browser.model.VaultJson
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import uniffi.core_vault.DocumentRecord
import uniffi.core_vault.KuzgunCore
import uniffi.core_vault.KuzgunException
import uniffi.core_vault.PageSummaryRecord
import uniffi.core_vault.ShieldEventRecord
import uniffi.core_vault.ShieldStats

enum class Phase { Booting, Onboarding, Locked, Unlocked }

sealed interface SummaryState {
    data object Idle : SummaryState
    data object Loading : SummaryState
    data class Done(val result: PageSummaryRecord) : SummaryState
    data class Failed(val message: String) : SummaryState
}

/** A kept document that is being read. The bytes stay in memory. */
class OpenDocument(val name: String, val bytes: ByteArray)

sealed interface UpdateState {
    data object Idle : UpdateState
    data object Checking : UpdateState
    data object Current : UpdateState
    data class Available(val release: Release) : UpdateState
    data class Downloading(val release: Release, val progress: Float) : UpdateState
    data class Failed(val message: String) : UpdateState
}

data class UiState(
    val phase: Phase = Phase.Booting,
    val vault: VaultData? = null,
    val busy: Boolean = false,
    val error: String? = null,
    val toast: String? = null,
    val tabs: List<Tab> = emptyList(),
    val activeTabId: String? = null,
    val ghost: Boolean = false,
    val xray: Boolean = false,
    val themeOpen: Boolean = false,
    val ring: Pair<Float, Float>? = null,
    val stats: ShieldStats? = null,
    val events: List<ShieldEventRecord> = emptyList(),
    val summary: SummaryState = SummaryState.Idle,
    /** The card deck of open tabs. */
    val deck: Boolean = false,
    /** The menu sheet and the full-screen settings. */
    val menu: Boolean = false,
    val settings: Boolean = false,
    val documents: List<DocumentRecord>? = null,
    val reading: OpenDocument? = null,
    val listening: Boolean = false,
    /** An address read from a QR code, waiting for a yes. */
    val scanned: String? = null,
    /** The live camera that reads QR codes. */
    val scanner: Boolean = false,
    /** The device sync screen. */
    val sync: SyncUi? = null,
    /** The KUZGUN Drop screen. */
    val drop: DropUi? = null,
    val update: UpdateState = UpdateState.Idle,
    val fullScreen: Boolean = false,
    val playing: Boolean = false,
    val pictureInPicture: Boolean = false,
) {
    val activeTab: Tab? get() = tabs.firstOrNull { it.id == activeTabId }
}

class KuzgunViewModel(application: Application) : AndroidViewModel(application), BrowserEngine.Listener {

    private val app = application as KuzgunApp
    internal val core: KuzgunCore = app.core
    internal val engine: BrowserEngine = app.engine
    val prefs = DevicePrefs(application)
    val quickUnlock = QuickUnlock(File(app.vaultDir, "quick_unlock.android"))
    internal val updates = ApkUpdate(application)

    internal val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    private var pollJob: Job? = null
    private var lastSeq: ULong = 0uL
    private var pendingUrl: String? = null

    /** The link to the user's computer while KUZGUN Drop is open. */
    internal var dropLink: uniffi.core_vault.DropLink? = null

    init {
        engine.listener = this
        engine.setDataSaver(prefs.dataSaver)
        engine.setAmoled(prefs.amoledNight)
        boot()
    }

    override fun onCleared() {
        if (engine.listener === this) engine.listener = null
        pollJob?.cancel()
        dropLink?.hangUp()
    }

    // ───────────────────────────── lifecycle ─────────────────────────────

    private fun boot() {
        val snap = core.snapshot()
        when {
            snap != null -> enter(VaultJson.parse(snap.dataJson))
            core.vaultExists() -> _state.update { it.copy(phase = Phase.Locked) }
            else -> _state.update { it.copy(phase = Phase.Onboarding) }
        }
    }

    private fun enter(data: VaultData) {
        syncPolicies(data.settings)
        _state.update { s ->
            // The tabs that were open when KUZGUN was last put away.
            val kept = if (s.tabs.isEmpty()) core.session().map { newTab(false).copy(url = it.url, title = it.title) } else s.tabs
            val tabs = kept.ifEmpty { listOf(newTab(false)) }
            s.copy(
                phase = Phase.Unlocked,
                vault = data,
                busy = false,
                error = null,
                tabs = tabs,
                activeTabId = s.activeTabId ?: tabs.first().id,
            )
        }
        startPolling()
        if (data.settings.autoUpdate) checkUpdate(asked = false)
        pendingUrl?.let {
            pendingUrl = null
            openExternal(it)
        }
    }

    /** A web link handed to us by Android: opens in a new tab once the vault is unlocked. */
    fun openExternal(url: String) {
        if (_state.value.phase != Phase.Unlocked) {
            pendingUrl = url
            return
        }
        addTab(false)
        navigate(url)
    }

    fun createVault(password: String, settings: Settings) = launchVault {
        withContext(Dispatchers.Default) {
            core.createVault(password)
            core.updateSettings(VaultJson.encode(settings))
        }.let { enter(VaultJson.parse(it.dataJson)) }
    }

    /** [opened] runs after a right password, [refused] after a wrong one. */
    fun unlock(password: String, refused: () -> Unit = {}, opened: () -> Unit = {}) = launchVault {
        val snap = try {
            withContext(Dispatchers.Default) { core.unlock(password) }
        } catch (e: KuzgunException.Failed) {
            if (e.code == "wrong_password") refused()
            throw e
        }
        opened()
        enter(VaultJson.parse(snap.dataJson))
    }

    fun setPictureInPicture(on: Boolean) = _state.update { it.copy(pictureInPicture = on) }

    private fun launchVault(block: suspend () -> Unit) {
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                block()
            } catch (e: KuzgunException.Failed) {
                _state.update { it.copy(busy = false, error = Errors.text(e.code, e.detail)) }
            }
        }
    }

    fun lock() {
        saveSession()
        pollJob?.cancel()
        _state.value.tabs.forEach { engine.close(it.id) }
        dropLink?.hangUp()
        dropLink = null
        com.kuzgun.browser.device.DropFiles.clear(getApplication())
        core.lock()
        lastSeq = 0uL
        _state.value = UiState(phase = Phase.Locked)
    }

    // ───────────────────────────── tabs & navigation ─────────────────────────────

    internal fun newTab(isPrivate: Boolean) = Tab(id = UUID.randomUUID().toString(), isPrivate = isPrivate, title = tx("Yeni Sekme"))

    /** A page from another device: a tab that loads only when it is first shown. */
    internal fun addSleepingTab(url: String, title: String) {
        if (!url.startsWith("https://") || _state.value.tabs.any { it.url == url }) return
        _state.update { it.copy(tabs = it.tabs + newTab(false).copy(url = url, title = title.ifBlank { url })) }
    }

    /** The vault changed behind our back (a sync): show what it holds now. */
    internal fun refreshVault() {
        val data = core.snapshot()?.let { VaultJson.parse(it.dataJson) } ?: return
        syncPolicies(data.settings)
        _state.update { it.copy(vault = data) }
    }

    fun addTab(isPrivate: Boolean = false) {
        val tab = newTab(isPrivate)
        _state.update { it.copy(tabs = it.tabs + tab, activeTabId = tab.id) }
    }

    fun selectTab(id: String) = _state.update { s -> if (s.tabs.any { it.id == id }) s.copy(activeTabId = id) else s }

    fun closeTab(id: String) {
        engine.close(id)
        _state.update { s ->
            var tabs = s.tabs.filterNot { it.id == id }
            if (tabs.isEmpty()) tabs = listOf(newTab(false))
            val active = if (s.activeTabId == id || tabs.none { it.id == s.activeTabId }) tabs.last().id else s.activeTabId
            s.copy(tabs = tabs, activeTabId = active)
        }
    }

    fun navigate(input: String) {
        val tab = _state.value.activeTab ?: return
        val url = Input.normalize(input, Input.engine(prefs.searchEngine).url)
        if (url == null) {
            toast(tx("Geçerli bir adres veya arama terimi girin."))
            return
        }
        val verdict = core.shieldCheck(url, null, "document")
        if (verdict.blocked) {
            onNavigationBlocked(url, verdict.category)
            return
        }
        val updated = tab.copy(url = url, title = Input.titleFor(url))
        _state.update { s -> s.copy(tabs = s.tabs.map { if (it.id == tab.id) updated else it }) }
        engine.load(updated, url)
    }

    fun goBack(): Boolean {
        val tab = _state.value.activeTab ?: return false
        if (tab.canGoBack) {
            engine.goBack(tab.id)
            return true
        }
        if (tab.url.isNotEmpty()) { // back to the start page
            engine.close(tab.id)
            patchTab(tab.id) { it.copy(url = "", title = tx("Yeni Sekme"), canGoBack = false, loading = false) }
            return true
        }
        return false
    }

    fun reload() = _state.value.activeTab?.let { engine.reload(it.id) }

    fun session(tab: Tab) = engine.session(tab)

    private fun patchTab(id: String, f: (Tab) -> Tab) =
        _state.update { s -> s.copy(tabs = s.tabs.map { if (it.id == id) f(it) else it }) }

    // BrowserEngine.Listener
    override fun onLocation(tabId: String, url: String) = patchTab(tabId) { it.copy(url = url) }
    override fun onTitle(tabId: String, title: String) = patchTab(tabId) { it.copy(title = title) }
    override fun onLoading(tabId: String, loading: Boolean) = patchTab(tabId) { it.copy(loading = loading) }
    override fun onCanGoBack(tabId: String, canGoBack: Boolean) = patchTab(tabId) { it.copy(canGoBack = canGoBack) }
    override fun onNavigationBlocked(url: String, category: String?) =
        toast(tx("Kalkan engelledi: %s", Input.titleFor(url) + (category?.let { " ($it)" } ?: "")))

    override fun onFullScreen(tabId: String, fullScreen: Boolean) = _state.update { it.copy(fullScreen = fullScreen) }

    override fun onPlayback(tabId: String, playing: Boolean, ended: Boolean) {
        // The decoy stays silent, whatever a page decides to do.
        if (_state.value.ghost) {
            if (playing) engine.silence()
            return
        }
        _state.update { it.copy(playing = playing) }
        if (!ended && prefs.backgroundPlayback) com.kuzgun.browser.device.MediaPlayback.show(app, playing)
    }

    override fun onLongPress(x: Float, y: Float) {
        if (!_state.value.ghost) _state.update { it.copy(ring = x to y) }
    }

    // ───────────────────────────── X-Ray, ring, theme ─────────────────────────────

    fun toggleXray() = _state.update { it.copy(xray = !it.xray) }
    fun setThemeOpen(open: Boolean) = _state.update { it.copy(themeOpen = open) }
    fun openRing(x: Float, y: Float) = _state.update { it.copy(ring = x to y) }
    fun closeRing() = _state.update { it.copy(ring = null) }

    private fun startPolling() {
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            while (isActive) {
                if (!_state.value.ghost) {
                    val (stats, fresh) = withContext(Dispatchers.Default) {
                        core.shieldStats() to core.shieldEventsSince(lastSeq)
                    }
                    if (fresh.isNotEmpty()) lastSeq = maxOf(lastSeq, fresh.maxOf { it.seq })
                    _state.update { s -> s.copy(stats = stats, events = (s.events + fresh).takeLast(MAX_EVENTS)) }
                }
                delay(POLL_MS)
            }
        }
    }

    // ───────────────────────────── ghost mode ─────────────────────────────

    fun toggleGhost() = setGhost(!_state.value.ghost)

    /** The UI flips first (so the morph starts at once); the burn follows. */
    fun setGhost(on: Boolean) {
        if (_state.value.ghost == on) return
        if (!on) {
            _state.update { it.copy(ghost = false) }
            return
        }
        engine.silence()
        _state.update { s ->
            val tabs = s.tabs.filterNot { it.isPrivate }.ifEmpty { listOf(newTab(false)) }
            s.copy(
                ghost = true,
                tabs = tabs,
                activeTabId = tabs.firstOrNull { it.id == s.activeTabId }?.id ?: tabs.first().id,
                xray = false,
                themeOpen = false,
                ring = null,
                events = emptyList(),
                stats = null,
                summary = SummaryState.Idle,
            )
        }
        lastSeq = 0uL
        viewModelScope.launch {
            engine.burn() // GeckoView must be driven from the main thread
            withContext(Dispatchers.Default) { core.ghostBurn(false) }
        }
    }

    // ───────────────────────────── summary ─────────────────────────────

    fun summarize() {
        val tab = _state.value.activeTab
        if (tab == null || tab.url.isEmpty()) {
            _state.update { it.copy(summary = SummaryState.Failed(tx("Özetlenecek bir sayfa açık değil."))) }
            return
        }
        _state.update { it.copy(summary = SummaryState.Loading) }
        viewModelScope.launch {
            val next = try {
                SummaryState.Done(withContext(Dispatchers.IO) { core.summarizeUrl(tab.url) })
            } catch (e: KuzgunException.Failed) {
                SummaryState.Failed(Errors.text(e.code, e.detail))
            }
            _state.update { it.copy(summary = next) }
        }
    }

    fun closeSummary() = _state.update { it.copy(summary = SummaryState.Idle) }

    // ───────────────────────────── vault edits ─────────────────────────────

    fun saveSettings(settings: Settings) = vaultEdit { core.updateSettings(VaultJson.encode(settings)) }

    fun saveTheme(theme: Theme, done: () -> Unit = {}) = vaultEdit(done) { core.updateTheme(VaultJson.encode(theme)) }

    fun addBookmark(title: String, url: String) = vaultEdit { core.addBookmark(title, url) }

    fun removeBookmark(bookmark: Bookmark) = vaultEdit { core.removeBookmark(bookmark.id) }

    private fun vaultEdit(done: () -> Unit = {}, op: () -> uniffi.core_vault.VaultSnapshot) {
        viewModelScope.launch {
            try {
                val snap = withContext(Dispatchers.Default) { op() }
                val data = VaultJson.parse(snap.dataJson)
                syncPolicies(data.settings)
                _state.update { it.copy(vault = data) }
                done()
            } catch (e: KuzgunException.Failed) {
                toast(Errors.text(e.code, e.detail))
            }
        }
    }

    fun checkFilters() {
        viewModelScope.launch {
            val msg = try {
                val r = withContext(Dispatchers.IO) { core.refreshFilters() }
                if (r != null) tx("Filtre listesi güncellendi (%s kural).", r.rules.toString()) else tx("Filtre listesi güncel.")
            } catch (e: KuzgunException.Failed) {
                Errors.text(e.code, e.detail)
            }
            toast(msg)
        }
    }

    /** Engine cookie policy + the marker the background worker reads while the vault is locked. */
    private fun syncPolicies(settings: Settings) {
        engine.applyPolicy(settings.blockThirdPartyCookies)
        val marker = File(app.vaultDir, KuzgunApp.AUTO_UPDATE_OFF_MARKER)
        if (settings.autoUpdate) marker.delete() else marker.writeText("off")
    }

    fun toast(message: String?) = _state.update { it.copy(toast = message) }

    private companion object {
        const val POLL_MS = 1000L
        const val MAX_EVENTS = 200
    }
}
