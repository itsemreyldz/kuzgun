package com.kuzgun.browser.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.Adjust
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.kuzgun.browser.KuzgunViewModel
import com.kuzgun.browser.UiState
import com.kuzgun.browser.model.Tab
import com.kuzgun.browser.model.Telemetry
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView

@Composable
fun BrowserScreen(vm: KuzgunViewModel, state: UiState, exitApp: () -> Unit) {
    val tab = state.activeTab
    var content by remember { mutableStateOf(androidx.compose.ui.unit.IntSize.Zero) }
    val context = LocalContext.current
    val node = remember { Telemetry.nodeId(context.filesDir.path) }

    BackHandler { if (!vm.goBack()) exitApp() }

    Column(Modifier.fillMaxSize().systemBarsPadding().background(Kz.Black)) {
        TopBar(vm, state, onRing = { vm.openRing(content.width / 2f, content.height / 2f) })
        if (tab?.loading == true) LinearProgressIndicator(Modifier.fillMaxWidth(), color = LocalKz.current.accent, trackColor = Kz.Black)

        Box(Modifier.weight(1f).fillMaxWidth().onSizeChanged { content = it }) {
            if (tab != null) {
                androidx.compose.runtime.key(tab.id) {
                    if (tab.url.isEmpty()) StartPage(vm, state, tab) else GeckoPane(remember { vm.session(tab) })
                }
            }
            SummaryCard(state.summary, tab?.url.orEmpty(), vm::closeSummary, Modifier.align(Alignment.BottomStart))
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
        StatusBar(state, node)
    }

    if (state.xray) XRaySheet(state, onClose = vm::toggleXray)
    if (state.themeOpen) {
        state.vault?.theme?.let { ThemeStudio(it, onSave = { t -> vm.saveTheme(t) { vm.setThemeOpen(false) } }, onClose = { vm.setThemeOpen(false) }) }
    }
}

@Composable
private fun TopBar(vm: KuzgunViewModel, state: UiState, onRing: () -> Unit) {
    val tab = state.activeTab
    Glass(Modifier.fillMaxWidth(), shape = RoundedCornerShape(0.dp)) {
        Column(Modifier.padding(horizontal = 4.dp, vertical = 2.dp)) {
            LazyRow(verticalAlignment = Alignment.CenterVertically) {
                items(state.tabs, key = { it.id }) { t ->
                    TabChip(t, selected = t.id == state.activeTabId, onSelect = { vm.selectTab(t.id) }, onClose = { vm.closeTab(t.id) })
                }
                item {
                    ToolButton(Icons.Default.Add, "Yeni sekme") { vm.addTab(false) }
                }
                item {
                    ToolButton(Icons.Default.AddCircleOutline, "Yeni gizli sekme", tint = LocalKz.current.ghost) { vm.addTab(true) }
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (tab != null && (tab.canGoBack || tab.url.isNotEmpty())) {
                    ToolButton(Icons.AutoMirrored.Filled.ArrowBack, "Geri") { vm.goBack() }
                }
                AddressField(tab, vm::navigate, Modifier.weight(1f))
                if (tab?.url?.isNotEmpty() == true) ToolButton(Icons.Default.Refresh, "Yenile") { vm.reload() }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                ToolButton(Icons.Default.AutoAwesome, "Sayfayı özetle") { vm.summarize() }
                ToolButton(Icons.Default.Visibility, "X-Ray aç/kapat", tint = if (state.xray) LocalKz.current.accent else Kz.InkDim) { vm.toggleXray() }
                ToolButton(Icons.Default.Adjust, "Komut halkası") { onRing() }
                ToolButton(Icons.Default.Palette, "Tema Stüdyosu") { vm.setThemeOpen(true) }
                ToolButton(Icons.Default.VisibilityOff, "Hayalet Mod", tint = LocalKz.current.ghost) { vm.setGhost(true) }
                ToolButton(Icons.Default.Lock, "Kasayı kilitle") { vm.lock() }
            }
        }
    }
}

@Composable
private fun AddressField(tab: Tab?, onGo: (String) -> Unit, modifier: Modifier) {
    var text by remember(tab?.id, tab?.url) { mutableStateOf(tab?.url.orEmpty()) }
    OutlinedTextField(
        value = text,
        onValueChange = { text = it },
        modifier = modifier.padding(horizontal = 4.dp),
        singleLine = true,
        placeholder = { Text("Ara veya adres gir") },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
        keyboardActions = KeyboardActions(onGo = { onGo(text) }),
        shape = RoundedCornerShape(12.dp),
        textStyle = androidx.compose.ui.text.TextStyle(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace, fontSize = 14.sp),
    )
}

@Composable
private fun TabChip(tab: Tab, selected: Boolean, onSelect: () -> Unit, onClose: () -> Unit) {
    val dot = if (tab.isPrivate) LocalKz.current.ghost else LocalKz.current.accent
    Row(
        Modifier.heightIn(min = 48.dp).width(150.dp).padding(2.dp)
            .background(if (selected) androidx.compose.ui.graphics.Color(0x1AFFFFFF) else androidx.compose.ui.graphics.Color.Transparent, RoundedCornerShape(12.dp))
            .clickable(onClickLabel = "Sekmeyi seç", onClick = onSelect)
            .padding(start = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).background(dot, CircleShape))
        Text(
            (if (tab.isPrivate) "Gizli · " else "") + tab.title,
            Modifier.weight(1f).padding(horizontal = 8.dp),
            color = if (selected) Kz.Ink else Kz.InkDim,
            maxLines = 1,
            fontSize = 13.sp,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
        )
        IconButton(onClick = onClose, modifier = Modifier.size(40.dp)) {
            Icon(Icons.Default.Close, contentDescription = "${tab.title} sekmesini kapat", Modifier.size(16.dp), tint = Kz.InkDim)
        }
    }
}

@Composable
private fun ToolButton(icon: ImageVector, label: String, tint: androidx.compose.ui.graphics.Color = Kz.InkDim, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(48.dp), colors = IconButtonDefaults.iconButtonColors(contentColor = tint)) {
        Icon(icon, contentDescription = label)
    }
}

@Composable
private fun StatusBar(state: UiState, node: String) {
    val s = state.stats
    Glass(Modifier.fillMaxWidth(), shape = RoundedCornerShape(0.dp)) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Mono("NODE #$node • XCHACHA20 ACTIVE • ${s?.blockedTotal ?: 0uL} BLOCKED", color = Kz.InkDim)
            Mono(if (s?.enabled == false) "KALKAN KAPALI" else "0 LEAKS", color = LocalKz.current.accent)
        }
    }
}

/** One GeckoView per visible tab; the session is owned by [BrowserEngine]. */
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
