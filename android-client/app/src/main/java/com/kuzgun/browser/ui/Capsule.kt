package com.kuzgun.browser.ui

// The one-hand control capsule: swipe left or right to change tabs, up for the
// card deck, hold for a voice command.

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Adjust
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.DocumentScanner
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.UiState
import com.kuzgun.browser.model.Gestures
import com.kuzgun.browser.model.Swipe
import com.kuzgun.browser.model.Tab
import com.kuzgun.browser.model.tx

/** Everything the capsule can ask for. */
class CapsuleActions(
    val go: (String) -> Unit,
    val back: () -> Unit,
    val reload: () -> Unit,
    val cycle: (Int) -> Unit,
    val deck: () -> Unit,
    val voice: () -> Unit,
    val newTab: () -> Unit,
    val summarize: () -> Unit,
    val xray: () -> Unit,
    val ring: () -> Unit,
    val ghost: () -> Unit,
    val lock: () -> Unit,
    val more: () -> Unit,
    val scanQr: () -> Unit,
    val scanDocument: () -> Unit,
)

@Composable
fun Capsule(state: UiState, actions: CapsuleActions) {
    val tab = state.activeTab
    Glass(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), shape = RoundedCornerShape(24.dp)) {
        Column(Modifier.padding(horizontal = 4.dp, vertical = 2.dp)) {
            Handle(state, actions)
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (tab != null && (tab.canGoBack || tab.url.isNotEmpty())) {
                    ToolButton(Icons.AutoMirrored.Filled.ArrowBack, tx("Geri"), onClick = actions.back)
                }
                AddressField(tab, actions, Modifier.weight(1f))
                if (tab?.url?.isNotEmpty() == true) ToolButton(Icons.Default.Refresh, tx("Yenile"), onClick = actions.reload)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.CenterVertically) {
                ToolButton(Icons.Default.Add, tx("Yeni sekme"), onClick = actions.newTab)
                TabCount(state.tabs.size, actions.deck)
                ToolButton(Icons.Default.AutoAwesome, tx("Sayfayı özetle"), onClick = actions.summarize)
                ToolButton(
                    Icons.Default.Visibility, tx("X-Ray aç/kapat"),
                    tint = if (state.xray) LocalKz.current.accent else Kz.InkDim, onClick = actions.xray,
                )
                ToolButton(Icons.Default.Adjust, tx("Komut halkası"), onClick = actions.ring)
                ToolButton(Icons.Default.VisibilityOff, tx("Hayalet Mod"), tint = LocalKz.current.ghost, onClick = actions.ghost)
                ToolButton(Icons.Default.Lock, tx("Kasayı kilitle"), onClick = actions.lock)
                ToolButton(Icons.Default.MoreVert, tx("Diğer"), onClick = actions.more)
            }
        }
    }
}

/** The grip with the current tab's name: where the gestures live. */
@Composable
private fun Handle(state: UiState, actions: CapsuleActions) {
    val now by rememberUpdatedState(actions)
    val tab = state.activeTab
    val title = (if (tab?.isPrivate == true) "${tx("Gizli")} · " else "") + (tab?.title ?: "")
    val voiceLabel = tx("Sesli komut")
    val nextLabel = tx("Sonraki sekme")
    val deckLabel = tx("Sekmeleri göster")
    Column(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 36.dp)
            .pointerInput(Unit) {
                var moved = Offset.Zero
                val threshold = 40.dp.toPx()
                detectDragGestures(
                    onDragStart = { moved = Offset.Zero },
                    onDrag = { change, amount ->
                        change.consume()
                        moved += amount
                    },
                    onDragEnd = {
                        when (Gestures.swipe(moved.x, moved.y, threshold)) {
                            Swipe.Left -> now.cycle(1)
                            Swipe.Right -> now.cycle(-1)
                            Swipe.Up -> now.deck()
                            null -> Unit
                        }
                    },
                )
            }
            .pointerInput(Unit) { detectTapGestures(onLongPress = { now.voice() }, onTap = { now.deck() }) }
            .semantics {
                // Screen readers cannot swipe here: the same moves as named actions.
                customActions = listOf(
                    CustomAccessibilityAction(voiceLabel) { now.voice(); true },
                    CustomAccessibilityAction(nextLabel) { now.cycle(1); true },
                    CustomAccessibilityAction(deckLabel) { now.deck(); true },
                )
            },
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(Modifier.padding(top = 4.dp).size(width = 36.dp, height = 4.dp).background(Color(0x40FFFFFF), RoundedCornerShape(2.dp)))
        Text(
            if (state.listening) tx("Dinliyor…") else title,
            color = if (state.listening) LocalKz.current.accent else Kz.InkDim,
            fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp),
        )
    }
}

@Composable
private fun TabCount(count: Int, onClick: () -> Unit) {
    val label = tx("Sekmeleri göster")
    IconButton(onClick = onClick, modifier = Modifier.size(44.dp).semantics { customActions = listOf(CustomAccessibilityAction(label) { onClick(); true }) }) {
        Box(Modifier.size(22.dp).border(1.5.dp, Kz.InkDim, RoundedCornerShape(6.dp)), contentAlignment = Alignment.Center) {
            Text(count.toString(), color = Kz.InkDim, fontSize = 11.sp)
        }
    }
}

@Composable
private fun AddressField(tab: Tab?, actions: CapsuleActions, modifier: Modifier) {
    var text by remember(tab?.id, tab?.url) { mutableStateOf(tab?.url.orEmpty()) }
    var scanning by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = text,
        onValueChange = { text = it },
        modifier = modifier.padding(horizontal = 4.dp),
        singleLine = true,
        placeholder = { Text(tx("Ara veya adres gir")) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, autoCorrectEnabled = false),
        keyboardActions = KeyboardActions(onGo = { actions.go(text) }),
        shape = RoundedCornerShape(16.dp),
        textStyle = androidx.compose.ui.text.TextStyle(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace, fontSize = 14.sp),
        trailingIcon = {
            Box {
                ToolButton(Icons.Default.QrCodeScanner, tx("Kamera ile tara")) { scanning = true }
                DropdownMenu(expanded = scanning, onDismissRequest = { scanning = false }) {
                    DropdownMenuItem(
                        text = { Text(tx("QR kodu oku")) },
                        leadingIcon = { Icon(Icons.Default.QrCodeScanner, null) },
                        onClick = { scanning = false; actions.scanQr() },
                    )
                    DropdownMenuItem(
                        text = { Text(tx("Belge tara")) },
                        leadingIcon = { Icon(Icons.Default.DocumentScanner, null) },
                        onClick = { scanning = false; actions.scanDocument() },
                    )
                }
            }
        },
    )
}

@Composable
fun ToolButton(icon: ImageVector, label: String, tint: Color = Kz.InkDim, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(44.dp), colors = IconButtonDefaults.iconButtonColors(contentColor = tint)) {
        Icon(icon, contentDescription = label)
    }
}
