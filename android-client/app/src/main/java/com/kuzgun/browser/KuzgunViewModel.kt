package com.kuzgun.browser

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.kuzgun.browser.engine.BrowserEngine
import com.kuzgun.browser.model.Bookmark
import com.kuzgun.browser.model.Input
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
) {
    val activeTab: Tab? get() = tabs.firstOrNull { it.id == activeTabId }
}

class KuzgunViewModel(application: Application) : AndroidViewModel(application), BrowserEngine.Listener {

    private val app = application as KuzgunApp
    private val core: KuzgunCore = app.core
    private val engine: BrowserEngine = app.engine

    private val _state = MutableStateFlow(UiState())
    val state: StateFlow<UiState> = _state.asStateFlow()

    private var pollJob: Job? = null
    private var lastSeq: ULong = 0uL
    private var pendingUrl: String? = null

    init {
        engine.listener = this
        boot()
    }

    override fun onCleared() {
        if (engine.listener === this) engine.listener = null
        pollJob?.cancel()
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
            val tabs = if (s.tabs.isEmpty()) listOf(newTab(false)) else s.tabs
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
        pendingUrl?.let {
            pendingUrl = null
            openExternal(it)
        }
    }

    /** An https link handed to us by Android: opens in a new tab once the vault is unlocked. */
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

    fun unlock(password: String) = launchVault {
        val snap = withContext(Dispatchers.Default) { core.unlock(password) }
        enter(VaultJson.parse(snap.dataJson))
    }

    private fun launchVault(block: suspend () -> Unit) {
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                block()
            } catch (e: KuzgunException.Failed) {
                _state.update { it.copy(busy = false, error = Errors.text(e.code, e.message)) }
            }
        }
    }

    fun lock() {
        pollJob?.cancel()
        _state.value.tabs.forEach { engine.close(it.id) }
        core.lock()
        lastSeq = 0uL
        _state.value = UiState(phase = Phase.Locked)
    }

    // ───────────────────────────── tabs & navigation ─────────────────────────────

    private fun newTab(isPrivate: Boolean) = Tab(id = UUID.randomUUID().toString(), isPrivate = isPrivate)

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
        val url = Input.normalize(input)
        if (url == null) {
            toast("Geçerli bir adres veya arama terimi girin.")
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
            patchTab(tab.id) { it.copy(url = "", title = "Yeni Sekme", canGoBack = false, loading = false) }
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
        toast("Kalkan engelledi${category?.let { " ($it)" } ?: ""}: ${Input.titleFor(url)}")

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
            _state.update { it.copy(summary = SummaryState.Failed("Özetlenecek bir sayfa açık değil.")) }
            return
        }
        _state.update { it.copy(summary = SummaryState.Loading) }
        viewModelScope.launch {
            val next = try {
                SummaryState.Done(withContext(Dispatchers.IO) { core.summarizeUrl(tab.url) })
            } catch (e: KuzgunException.Failed) {
                SummaryState.Failed(Errors.text(e.code, e.message))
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
                toast(Errors.text(e.code, e.message))
            }
        }
    }

    fun checkFilters() {
        viewModelScope.launch {
            val msg = try {
                val r = withContext(Dispatchers.IO) { core.refreshFilters() }
                if (r != null) "Filtre listesi güncellendi (${r.rules} kural)." else "Filtre listesi güncel."
            } catch (e: KuzgunException.Failed) {
                Errors.text(e.code, e.message)
            }
            toast(msg)
        }
    }

    /** Engine cookie policy + the marker the background worker reads while the vault is locked. */
    private fun syncPolicies(settings: Settings) {
        engine.applyPolicy(settings.blockThirdPartyCookies)
        val marker = File(app.dataDir, KuzgunApp.AUTO_UPDATE_OFF_MARKER)
        if (settings.autoUpdate) marker.delete() else marker.writeText("off")
    }

    fun toast(message: String?) = _state.update { it.copy(toast = message) }

    private companion object {
        const val POLL_MS = 1000L
        const val MAX_EVENTS = 200
    }
}
