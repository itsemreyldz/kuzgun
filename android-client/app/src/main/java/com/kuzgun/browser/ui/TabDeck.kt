package com.kuzgun.browser.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.model.Input
import com.kuzgun.browser.model.Tab
import com.kuzgun.browser.model.tx

/** Open tabs as a deck of tilted cards; the newest lies on top. */
@Composable
fun TabDeck(
    tabs: List<Tab>,
    active: String?,
    onPick: (String) -> Unit,
    onClose: (String) -> Unit,
    onNew: (Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    BackHandler(onBack = onDismiss)
    val list = rememberLazyListState(initialFirstVisibleItemIndex = tabs.indexOfFirst { it.id == active }.coerceAtLeast(0))
    Column(Modifier.fillMaxSize().background(Kz.Black).systemBarsPadding()) {
        LazyColumn(
            state = list,
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 32.dp),
            verticalArrangement = Arrangement.spacedBy((-48).dp),
        ) {
            items(tabs, key = { it.id }) { tab ->
                val tone = if (tab.isPrivate) LocalKz.current.ghost else LocalKz.current.accent
                Glass(
                    Modifier
                        .fillMaxWidth()
                        .height(160.dp)
                        .graphicsLayer {
                            rotationX = -14f
                            cameraDistance = 12f * density
                        }
                        .background(Kz.Surface, androidx.compose.foundation.shape.RoundedCornerShape(20.dp))
                        .clickable(onClickLabel = tx("Sekmeyi seç")) { onPick(tab.id) },
                ) {
                    Column(Modifier.padding(start = 16.dp, end = 4.dp, top = 4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                (if (tab.isPrivate) "${tx("Gizli")} · " else "") + tab.title,
                                color = if (tab.id == active) tone else Kz.Ink,
                                maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 15.sp, modifier = Modifier.weight(1f),
                            )
                            ToolButton(Icons.Default.Close, tx("Sekmeyi kapat")) { onClose(tab.id) }
                        }
                        Mono(if (tab.url.isEmpty()) tx("Başlangıç sayfası") else Input.host(tab.url))
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
            ToolButton(Icons.Default.Add, tx("Yeni sekme")) { onNew(false) }
            ToolButton(Icons.Default.AddCircleOutline, tx("Yeni gizli sekme"), tint = LocalKz.current.ghost) { onNew(true) }
            ToolButton(Icons.Default.Close, tx("Desteyi kapat"), onClick = onDismiss)
        }
    }
}
