package com.kuzgun.browser.ui

// The bottom bar: one line with back, the address and search field, the tab button and the menu.
// Everything else lives in the menu (MenuSheet) and the settings screen.

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.UiState
import com.kuzgun.browser.model.Gestures
import com.kuzgun.browser.model.Swipe
import com.kuzgun.browser.model.Tab
import com.kuzgun.browser.model.tx

/** What the bar can ask for. */
class CapsuleActions(
    val go: (String) -> Unit,
    val back: () -> Unit,
    val cycle: (Int) -> Unit,
    val deck: () -> Unit,
    val voice: () -> Unit,
    val menu: () -> Unit,
)

@Composable
fun Capsule(state: UiState, actions: CapsuleActions) {
    val tab = state.activeTab
    val canGoBack = tab != null && (tab.canGoBack || tab.url.isNotEmpty())
    Glass(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), shape = RoundedCornerShape(28.dp)) {
        Row(Modifier.padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            ToolButton(
                Icons.AutoMirrored.Filled.ArrowBack, tx("Geri"),
                tint = if (canGoBack) Kz.Ink else Kz.InkDim.copy(alpha = 0.4f), onClick = actions.back,
            )
            AddressField(tab, state.listening, actions, Modifier.weight(1f))
            TabButton(state.tabs.size, actions)
            ToolButton(Icons.Default.MoreVert, tx("Menü"), onClick = actions.menu)
        }
    }
}

/** The tab button: a tap opens the deck; a swipe sideways changes tab; a long press listens for a command. */
@Composable
private fun TabButton(count: Int, actions: CapsuleActions) {
    val now by rememberUpdatedState(actions)
    val voiceLabel = tx("Sesli komut")
    val nextLabel = tx("Sonraki sekme")
    val deckLabel = tx("Sekmeleri göster")
    Box(
        Modifier
            .size(48.dp)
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
                contentDescription = deckLabel
                customActions = listOf(
                    CustomAccessibilityAction(deckLabel) { now.deck(); true },
                    CustomAccessibilityAction(nextLabel) { now.cycle(1); true },
                    CustomAccessibilityAction(voiceLabel) { now.voice(); true },
                )
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(24.dp).border(1.5.dp, Kz.InkDim, RoundedCornerShape(6.dp)), contentAlignment = Alignment.Center) {
            Text(count.toString(), color = Kz.InkDim, fontSize = 11.sp)
        }
    }
}

/** One line: the address of the page, or what the user types. Enter or the search key opens it. */
@Composable
private fun AddressField(tab: Tab?, listening: Boolean, actions: CapsuleActions, modifier: Modifier) {
    val focus = LocalFocusManager.current
    var field by remember(tab?.id, tab?.url) { mutableStateOf(TextFieldValue(tab?.url.orEmpty())) }
    // Just focused: the tap that follows only moves the cursor, which would put typing inside the old address.
    var fresh by remember { mutableStateOf(false) }
    val submit = {
        focus.clearFocus()
        actions.go(field.text)
    }
    val now by rememberUpdatedState(actions)
    var focused by remember { mutableStateOf(false) }
    var width by remember { mutableStateOf(0f) }
    Box(
        modifier
            .onSizeChanged { width = it.width.toFloat() }
            // A sideways drag across the bar changes tab. Watched before the field sees it, and only
            // while the field is not being edited, so moving the cursor and selecting text still work.
            .pointerInput(focused) {
                if (focused) return@pointerInput
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    var moved = Offset.Zero
                    do {
                        val event = awaitPointerEvent(PointerEventPass.Initial)
                        event.changes.firstOrNull { it.id == down.id }?.let { moved += it.positionChange() }
                        // Once it is a drag, the field must not see it as a tap: it would take focus and open the keyboard.
                        if (Gestures.isDrag(moved.x, moved.y, viewConfiguration.touchSlop)) event.changes.forEach { it.consume() }
                    } while (event.changes.any { it.pressed })
                    Gestures.barSwipe(moved.x, moved.y, width)?.let { now.cycle(it) }
                }
            }
            .padding(horizontal = 2.dp)
            .height(44.dp)
            .background(Kz.Black.copy(alpha = 0.55f), RoundedCornerShape(22.dp))
            .border(1.dp, Kz.Line, RoundedCornerShape(22.dp))
            .padding(horizontal = 16.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        BasicTextField(
            value = field,
            onValueChange = { new ->
                // A cursor move right after focusing keeps the whole address selected: typing replaces it.
                field = if (fresh && new.text == field.text) new.copy(selection = TextRange(0, new.text.length)) else new
                fresh = false
            },
            modifier = Modifier
                .fillMaxWidth()
                .onFocusChanged {
                    focused = it.isFocused
                    fresh = it.isFocused
                    if (it.isFocused) field = field.copy(selection = TextRange(0, field.text.length))
                },
            singleLine = true,
            textStyle = TextStyle(color = Kz.Ink, fontFamily = FontFamily.Monospace, fontSize = 14.sp),
            cursorBrush = SolidColor(LocalKz.current.accent),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Search, autoCorrectEnabled = false),
            keyboardActions = KeyboardActions(onSearch = { submit() }, onGo = { submit() }),
            decorationBox = { inner ->
                if (field.text.isEmpty()) {
                    Text(
                        if (listening) tx("Dinliyor…") else tx("Ara veya adres gir"),
                        color = if (listening) LocalKz.current.accent else Kz.InkDim,
                        fontSize = 14.sp, maxLines = 1,
                    )
                }
                inner()
            },
        )
    }
}

@Composable
fun ToolButton(icon: ImageVector, label: String, tint: Color = Kz.InkDim, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.size(48.dp), colors = IconButtonDefaults.iconButtonColors(contentColor = tint)) {
        Icon(icon, contentDescription = label)
    }
}
