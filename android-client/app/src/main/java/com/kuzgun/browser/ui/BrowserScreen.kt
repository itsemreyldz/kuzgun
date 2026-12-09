package com.kuzgun.browser.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.kuzgun.browser.KuzgunViewModel
import com.kuzgun.browser.UiState
import com.kuzgun.browser.answerScan
import com.kuzgun.browser.closeDocuments
import com.kuzgun.browser.closeReading
import com.kuzgun.browser.closeScanner
import com.kuzgun.browser.closeSync
import com.kuzgun.browser.hostPairing
import com.kuzgun.browser.joinDevice
import com.kuzgun.browser.onScanned
import com.kuzgun.browser.acceptDropFile
import com.kuzgun.browser.closeDrop
import com.kuzgun.browser.connectDrop
import com.kuzgun.browser.copyDropText
import com.kuzgun.browser.destroyAndExit
import com.kuzgun.browser.dismissDrop
import com.kuzgun.browser.openDrop
import com.kuzgun.browser.openDropTab
import com.kuzgun.browser.openSync
import com.kuzgun.browser.sendDropTab
import com.kuzgun.browser.sendDropText
import com.kuzgun.browser.stopHosting
import com.kuzgun.browser.cycleTab
import com.kuzgun.browser.dismissUpdate
import com.kuzgun.browser.installUpdate
import com.kuzgun.browser.checkUpdate
import com.kuzgun.browser.model.Telemetry
import com.kuzgun.browser.model.tx
import com.kuzgun.browser.openDocuments
import com.kuzgun.browser.read
import com.kuzgun.browser.removeDocument
import com.kuzgun.browser.saveOffline
import com.kuzgun.browser.setDeck
import com.kuzgun.browser.clearSiteData
import com.kuzgun.browser.setMenu
import com.kuzgun.browser.setSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView

/** What only the activity can do. */
interface Phone {
    fun exit()
    fun scanQr()
    /** Choose a photo or file to send to the computer (KUZGUN Drop). */
    fun pickDropFile()
    /** Leave and drop out of the recent-apps list. */
    fun exitAndRemove()
    fun launcherVisible(): Boolean
    fun setLauncherVisible(visible: Boolean)
    fun copyText(text: String)
    fun scanDocument()
    fun voice()
    fun defaultBrowser()
    /** Asked when the user looks for updates: so a new version can be announced. */
    fun allowNotices()
    fun shakeToShred(on: Boolean)
    /** Allow or block screenshots and screen recording: the window's secure flag is cleared or applied again. */
    fun allowScreenshots(on: Boolean)
    /** The screen is built again, so every text is drawn in the language just chosen. */
    fun restart()
}

@Composable
fun BrowserScreen(vm: KuzgunViewModel, state: UiState, phone: Phone) {
    val tab = state.activeTab
    var content by remember { mutableStateOf(androidx.compose.ui.unit.IntSize.Zero) }
    val context = LocalContext.current
    val node = remember { Telemetry.nodeId(context.filesDir.path) }
    // A wide screen keeps the controls on top; a phone keeps them under the thumb.
    val wide = LocalConfiguration.current.screenWidthDp >= 768
    val bare = state.fullScreen || state.pictureInPicture

    // Settings has its own back handling; the page's back button is for the page.
    BackHandler(enabled = !state.settings) { if (!vm.goBack()) phone.exit() }

    val actions = CapsuleActions(
        go = vm::navigate,
        back = { vm.goBack() },
        cycle = vm::cycleTab,
        deck = { vm.setDeck(true) },
        voice = phone::voice,
        menu = { vm.setMenu(true) },
    )

    if (!state.settings) Column(Modifier.fillMaxSize().background(Kz.Black).then(if (bare) Modifier else Modifier.systemBarsPadding().imePadding())) {
        if (wide && !bare) Capsule(state, actions)
        if (tab?.loading == true && !bare) LinearProgressIndicator(Modifier.fillMaxWidth(), color = LocalKz.current.accent, trackColor = Kz.Black)

        Box(Modifier.weight(1f).fillMaxWidth().onSizeChanged { content = it }) {
            if (tab != null) {
                androidx.compose.runtime.key(tab.id) {
                    if (tab.url.isEmpty()) StartPage(vm, state, tab) else GeckoPane(remember { vm.session(tab) })
                }
            }
            SummaryCard(state.summary, tab?.url.orEmpty(), vm::closeSummary, Modifier.align(Alignment.BottomStart))
            if (!bare) UpdateCard(state.update, vm::installUpdate, vm::dismissUpdate, Modifier.align(Alignment.TopEnd))
            state.ring?.let { (x, y) ->
                RadialCommandRing(
                    center = x to y,
                    bounds = content.width.toFloat() to content.height.toFloat(),
                    xrayOn = state.xray,
                    onPick = { item ->
                        vm.closeRing()
                        when (item) {
                            RingItem.PrivateTab -> vm.addTab(isPrivate = true)
                            RingItem.Summarize -> vm.summarize()
                            RingItem.XRay -> vm.toggleXray()
                            RingItem.Ghost -> vm.setGhost(true)
                        }
                    },
                    onDismiss = vm::closeRing,
                )
            }
        }
        if (!bare) {
            StatusBar(state, node)
            if (!wide) Capsule(state, actions)
        }
    }

    if (state.deck) {
        TabDeck(
            state.tabs, state.activeTabId,
            onPick = { vm.selectTab(it); vm.setDeck(false) },
            onClose = vm::closeTab,
            onNew = { vm.addTab(it); vm.setDeck(false) },
            onDismiss = { vm.setDeck(false) },
        )
    }
    state.documents?.let { list ->
        DocumentList(list, onRead = { vm.read(it.id, it.name) }, onRemove = vm::removeDocument, onScan = phone::scanDocument, onClose = vm::closeDocuments)
    }
    state.reading?.let { DocumentReader(it, vm::closeReading) }
    if (state.menu) {
        MenuSheet(
            xrayOn = state.xray,
            hasPage = tab?.url?.isNotEmpty() == true,
            actions = MenuActions(
                newTab = { vm.addTab(false) },
                newPrivateTab = { vm.addTab(true) },
                reload = { vm.reload() },
                summarize = vm::summarize,
                xray = vm::toggleXray,
                ring = { vm.openRing(content.width / 2f, content.height / 2f) },
                voice = phone::voice,
                scanQr = phone::scanQr,
                scanDocument = phone::scanDocument,
                saveOffline = vm::saveOffline,
                documents = vm::openDocuments,
                ghost = { vm.setGhost(true) },
                lock = vm::lock,
                destroy = { vm.destroyAndExit(phone::exitAndRemove) },
                settings = { vm.setSettings(true) },
                close = { vm.setMenu(false) },
            ),
        )
    }
    if (state.settings) {
        SettingsScreen(
            vm.prefs, state.vault?.settings, vm.quickUnlock.enabled, vm.updates.current, state.update,
            SettingsActions(
                close = { vm.setSettings(false) },
                chooseEngine = { vm.prefs.searchEngine = it },
                chooseLanguage = { code ->
                    vm.prefs.language = code
                    com.kuzgun.browser.model.Lang.choose(code.ifEmpty { com.kuzgun.browser.model.Lang.phone() })
                    phone.restart()
                },
                saveSettings = vm::saveSettings,
                lock = vm::lock,
                forgetBiometric = vm.quickUnlock::forget,
                clearSiteData = vm::clearSiteData,
                theme = { vm.setSettings(false); vm.setThemeOpen(true) },
                sync = vm::openSync,
                drop = { vm.openDrop() },
                amoled = { vm.prefs.amoledNight = it; vm.engine.setAmoled(it); vm.reload() },
                launcherVisible = phone::launcherVisible,
                setLauncherVisible = phone::setLauncherVisible,
                dataSaver = { vm.prefs.dataSaver = it; vm.engine.setDataSaver(it); vm.reload() },
                shake = phone::shakeToShred,
                screenshots = phone::allowScreenshots,
                defaultBrowser = phone::defaultBrowser,
                checkUpdate = { phone.allowNotices(); vm.checkUpdate(asked = true) },
            ),
        )
    }
    state.sync?.let { sync ->
        SyncScreen(
            sync,
            SyncActions(close = vm::closeSync, host = vm::hostPairing, stopHosting = vm::stopHosting, scan = phone::scanQr, join = vm::joinDevice),
        )
    }
    state.drop?.let { drop ->
        DropScreen(
            drop,
            canSendPage = tab?.url?.let { it.startsWith("https://") || it.startsWith("http://") } == true && tab.isPrivate.not(),
            DropActions(
                close = vm::closeDrop, scan = phone::scanQr, connect = vm::connectDrop,
                sendPage = { tab?.let { vm.sendDropTab(it.url) } }, sendText = vm::sendDropText, pickFile = phone::pickDropFile,
                openTab = vm::openDropTab, copy = { vm.copyDropText(it, phone::copyText) }, accept = vm::acceptDropFile, dismiss = vm::dismissDrop,
            ),
        )
    }
    if (state.scanner) ScanScreen(tx("Diğer cihazdaki QR kodunu kameraya tutun."), onText = vm::onScanned, onClose = vm::closeScanner)
    state.scanned?.let { text ->
        AlertDialog(
            onDismissRequest = { vm.answerScan(false) },
            title = { Text(tx("QR kodu okundu")) },
            text = { Text(text, maxLines = 8) },
            confirmButton = { TextButton(onClick = { vm.answerScan(true) }) { Text(tx("Aç")) } },
            dismissButton = { TextButton(onClick = { vm.answerScan(false) }) { Text(tx("Vazgeç")) } },
        )
    }
    if (state.xray) XRaySheet(state, onClose = vm::toggleXray)
    if (state.themeOpen) {
        state.vault?.theme?.let { ThemeStudio(it, onSave = { t -> vm.saveTheme(t) { vm.setThemeOpen(false) } }, onClose = { vm.setThemeOpen(false) }) }
    }
}

@Composable
private fun StatusBar(state: UiState, node: String) {
    val s = state.stats
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp), horizontalArrangement = Arrangement.SpaceBetween) {
        Mono("NODE #$node • XCHACHA20 • ${s?.blockedTotal ?: 0uL} BLOCKED", color = Kz.InkDim)
        Mono(if (s?.enabled == false) tx("KALKAN KAPALI") else "0 LEAKS", color = LocalKz.current.accent)
    }
}

/** One GeckoView per visible tab; the session is owned by [com.kuzgun.browser.engine.BrowserEngine]. */
@Composable
private fun GeckoPane(session: GeckoSession) {
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { GeckoView(it) },
        update = { view ->
            if (view.session !== session) {
                if (view.session != null) view.releaseSession()
                view.setSession(session)
            }
        },
        onRelease = { it.releaseSession() },
    )
}
