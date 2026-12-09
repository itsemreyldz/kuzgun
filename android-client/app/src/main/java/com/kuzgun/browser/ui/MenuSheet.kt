package com.kuzgun.browser.ui

// The menu behind the bar's three dots: what used to crowd the bottom row, in tidy tiles,
// with the full-screen settings one tap away.

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Adjust
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.DocumentScanner
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SaveAlt
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.model.tx

class MenuActions(
    val newTab: () -> Unit,
    val newPrivateTab: () -> Unit,
    val reload: () -> Unit,
    val summarize: () -> Unit,
    val xray: () -> Unit,
    val ring: () -> Unit,
    val voice: () -> Unit,
    val scanQr: () -> Unit,
    val scanDocument: () -> Unit,
    val saveOffline: () -> Unit,
    val documents: () -> Unit,
    val ghost: () -> Unit,
    val lock: () -> Unit,
    val destroy: () -> Unit,
    val settings: () -> Unit,
    val close: () -> Unit,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MenuSheet(xrayOn: Boolean, hasPage: Boolean, actions: MenuActions) {
    val accent = LocalKz.current.accent
    val ghost = LocalKz.current.ghost
    // Each tile closes the menu first, then does its work.
    fun run(block: () -> Unit): () -> Unit = { actions.close(); block() }
    val tiles = listOf(
        Tile(Icons.Default.Add, tx("Yeni sekme"), run(actions.newTab)),
        Tile(Icons.Default.AddCircleOutline, tx("Yeni gizli sekme"), run(actions.newPrivateTab), tint = ghost),
        Tile(Icons.Default.Refresh, tx("Yenile"), run(actions.reload), enabled = hasPage),
        Tile(Icons.Default.AutoAwesome, tx("Sayfayı özetle"), run(actions.summarize), enabled = hasPage),
        Tile(Icons.Default.Visibility, tx("X-Ray aç/kapat"), run(actions.xray), tint = if (xrayOn) accent else Kz.InkDim),
        Tile(Icons.Default.Adjust, tx("Komut halkası"), run(actions.ring)),
        Tile(Icons.Default.Mic, tx("Sesli komut"), run(actions.voice)),
        Tile(Icons.Default.QrCodeScanner, tx("QR kodu oku"), run(actions.scanQr)),
        Tile(Icons.Default.DocumentScanner, tx("Belge tara"), run(actions.scanDocument)),
        Tile(Icons.Default.SaveAlt, tx("Çevrimdışı Kaydet"), run(actions.saveOffline), enabled = hasPage),
        Tile(Icons.Default.FolderOpen, tx("Belgeler"), run(actions.documents)),
        Tile(Icons.Default.VisibilityOff, tx("Hayalet Mod"), run(actions.ghost), tint = ghost),
        Tile(Icons.Default.Lock, tx("Kasayı kilitle"), run(actions.lock)),
        Tile(Icons.Default.DeleteForever, tx("İmha Et ve Çık"), run(actions.destroy), tint = ghost),
        Tile(Icons.Default.Settings, tx("Ayarlar"), run(actions.settings), tint = accent),
    )
    ModalBottomSheet(onDismissRequest = actions.close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Kz.Surface) {
        Column(Modifier.padding(horizontal = 12.dp).padding(bottom = 16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            tiles.chunked(3).forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    row.forEach { TileView(it, Modifier.weight(1f)) }
                    repeat(3 - row.size) { Column(Modifier.weight(1f)) {} }
                }
            }
        }
    }
}

private class Tile(val icon: ImageVector, val label: String, val onClick: () -> Unit, val tint: Color = Kz.InkDim, val enabled: Boolean = true)

@Composable
private fun TileView(tile: Tile, modifier: Modifier) {
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier
            .heightIn(min = 88.dp)
            .clip(shape)
            .background(Kz.Black.copy(alpha = 0.35f))
            .let { if (tile.enabled) it.clickable(onClick = tile.onClick) else it }
            .semantics { role = Role.Button }
            .padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        val tint = if (tile.enabled) tile.tint else Kz.InkDim.copy(alpha = 0.35f)
        Icon(tile.icon, contentDescription = null, tint = tint)
        Text(
            tile.label, color = if (tile.enabled) Kz.Ink else Kz.InkDim.copy(alpha = 0.5f), fontSize = 12.sp,
            textAlign = TextAlign.Center, maxLines = 2, modifier = Modifier.padding(top = 6.dp),
        )
    }
}
