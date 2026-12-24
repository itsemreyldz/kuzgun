package com.kuzgun.browser.ui

import com.kuzgun.browser.model.mark
import com.kuzgun.browser.model.tx
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddCircleOutline
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.kuzgun.browser.SummaryState
import com.kuzgun.browser.UiState
import com.kuzgun.browser.model.Input
import com.kuzgun.browser.model.Radial
import com.kuzgun.browser.model.Theme
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt
import uniffi.core_vault.ShieldEventRecord

// ───────────────────────────── radial command ring ─────────────────────────────

enum class RingItem { PrivateTab, Summarize, XRay, Ghost }

private const val RING_RADIUS_DP = 104f
private const val ITEM_DP = 64f

/**
 * Opens at the long-pressed point (or the page centre from the toolbar).
 * Tap a segment to run it; tap outside to dismiss.
 */
@Composable
fun RadialCommandRing(
    center: Pair<Float, Float>,
    bounds: Pair<Float, Float>,
    xrayOn: Boolean,
    onPick: (RingItem) -> Unit,
    onDismiss: () -> Unit,
) {
    val density = LocalDensity.current
    val radius = with(density) { RING_RADIUS_DP.dp.toPx() }
    val item = with(density) { ITEM_DP.dp.toPx() }
    val c = Radial.clamp(Radial.Point(center.first, center.second), radius + item / 2, with(density) { 8.dp.toPx() }, bounds.first, bounds.second)
    val entries = listOf(
        Triple(RingItem.PrivateTab, tx("Yeni Gizli Sekme"), Icons.Default.AddCircleOutline),
        Triple(RingItem.Summarize, tx("Sayfayı Özetle"), Icons.Default.AutoAwesome),
        Triple(RingItem.XRay, if (xrayOn) tx("X-Ray Kapat") else tx("X-Ray Aç"), Icons.Default.Visibility),
        Triple(RingItem.Ghost, tx("Hayalet Mod (RAM Yak)"), Icons.Default.VisibilityOff),
    )
    val spread by animateFloatAsState(1f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMedium), label = "ring")
    val positions = Radial.positions(entries.size, radius * spread)

    Box(Modifier.fillMaxSize().background(Color(0x66000000)).clickable(onClickLabel = tx("Halkayı kapat"), onClick = onDismiss)) {
        entries.forEachIndexed { i, (kind, label, icon) ->
            val tone = if (kind == RingItem.Ghost) LocalKz.current.ghost else LocalKz.current.accent
            Glass(
                modifier = Modifier
                    .offset { IntOffset((c.x + positions[i].x - item / 2).roundToInt(), (c.y + positions[i].y - item / 2).roundToInt()) }
                    .size(ITEM_DP.dp)
                    .semantics { contentDescription = label }
                    .clickable(onClickLabel = label) { onPick(kind) },
                shape = CircleShape,
            ) {
                Box(contentAlignment = Alignment.Center) { Icon(icon, contentDescription = null, tint = tone, modifier = Modifier.size(28.dp)) }
            }
        }
        // legend, so the icon-only buttons are never ambiguous
        Glass(Modifier.offset { IntOffset((c.x - radius).roundToInt().coerceAtLeast(8), (c.y + radius + item).roundToInt()) }) {
            Column(Modifier.padding(10.dp)) { entries.forEach { Mono(it.second, color = Kz.Ink) } }
        }
    }
}

// ───────────────────────────── X-Ray ─────────────────────────────

private val CATEGORY_LABEL = mapOf(
    "ad" to mark("REKLAM"), "tracker" to mark("İZLEYİCİ"), "fingerprint" to mark("PARMAK İZİ"), "cookie" to mark("ÇEREZ"), "malware" to mark("ZARARLI"),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun XRaySheet(state: UiState, onClose: () -> Unit) {
    var only by remember { mutableStateOf<String?>(null) }
    val shown = remember(state.events, only) {
        (if (only == null) state.events else state.events.filter { it.kind == only }).asReversed().take(100)
    }
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Kz.Surface) {
        Column(Modifier.padding(horizontal = 16.dp)) {
            Mono(tx("X-RAY CANLI"), color = LocalKz.current.ghost)
            Mono(tx("%s engellendi • %s kural", (state.stats?.blockedTotal ?: 0uL).toString(), (state.stats?.rules ?: 0u).toString()))
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(selected = only == null, onClick = { only = null }, label = { Text(tx("Tümü %s", state.events.size.toString()), fontSize = 12.sp) })
                listOf("tracker", "ad", "fingerprint").forEach { k ->
                    FilterChip(
                        selected = only == k,
                        onClick = { only = if (only == k) null else k },
                        label = { Text("${tx(CATEGORY_LABEL.getValue(k))} ${state.events.count { it.kind == k }}", fontSize = 12.sp) },
                    )
                }
            }
            if (shown.isEmpty()) {
                Text(if (state.stats?.enabled == false) tx("Bu oturumda engellenen öğe yok. Kalkan kapalı.") else tx("Bu oturumda engellenen öğe yok. Kalkan aktif ve izliyor."), color = Kz.InkDim, modifier = Modifier.padding(vertical = 24.dp))
            } else {
                LazyColumn(Modifier.heightIn(max = 480.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(shown, key = { it.seq.toString() }) { e -> EventRow(e) }
                }
            }
        }
    }
}

@Composable
private fun EventRow(e: ShieldEventRecord) {
    val clock = remember(e.tsMs) { SimpleDateFormat("HH:mm:ss", Locale.US).format(Date(e.tsMs.toLong())) }
    Glass(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Mono(CATEGORY_LABEL[e.kind]?.let { tx(it) } ?: e.kind, color = LocalKz.current.ghost)
                Mono(clock)
            }
            Text(if (e.kind == "fingerprint") e.target else Input.host(e.target).ifEmpty { e.target }, color = Kz.Ink, fontSize = 13.sp, maxLines = 2)
            Mono(e.rule)
        }
    }
}

// ───────────────────────────── summary ─────────────────────────────

@Composable
fun SummaryCard(summary: SummaryState, url: String, onClose: () -> Unit, modifier: Modifier = Modifier) {
    if (summary is SummaryState.Idle) return
    Glass(modifier.padding(12.dp).fillMaxWidth().heightIn(max = 360.dp)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Mono(tx("YEREL ÖZET"), color = LocalKz.current.accent)
                    Text((summary as? SummaryState.Done)?.result?.title ?: Input.titleFor(url), color = Kz.InkDim, maxLines = 1, fontSize = 13.sp)
                }
                IconButton(onClick = onClose, modifier = Modifier.heightIn(min = 48.dp)) {
                    Icon(Icons.Default.Close, contentDescription = tx("Özeti kapat"), tint = Kz.InkDim)
                }
            }
            when (summary) {
                SummaryState.Loading -> Text(tx("Sayfa cihazınızda okunuyor ve özetleniyor…"), color = Kz.InkDim)
                is SummaryState.Failed -> Text(summary.message, color = LocalKz.current.ghost)
                is SummaryState.Done -> {
                    if (summary.result.sentences.isEmpty()) {
                        Text(tx("Bu sayfada özetlenecek kadar düz metin bulunamadı."), color = Kz.InkDim)
                    } else {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(summary.result.sentences) { Text("• $it", color = Kz.Ink, fontSize = 14.sp) }
                        }
                    }
                    Mono(tx("%s kelime • sunucu yok", summary.result.wordCount.toString()))
                }
                SummaryState.Idle -> Unit
            }
        }
    }
}

// ───────────────────────────── theme studio ─────────────────────────────

private data class Preset(val name: String, val accent: String, val ghost: String)

private val PRESETS = listOf(
    Preset(mark("Soğuk Zümrüt"), "#10B981", "#E11D48"),
    Preset(mark("Çelik Mavisi"), "#38BDF8", "#E11D48"),
    Preset(mark("Kehribar"), "#F59E0B", "#E11D48"),
    Preset(mark("Grafit Mor"), "#A78BFA", "#E11D48"),
)

@Composable
fun ThemeStudio(saved: Theme, onSave: (Theme) -> Unit, onClose: () -> Unit) {
    var draft by remember { mutableStateOf(saved) }
    val dirty = draft != saved
    Dialog(onDismissRequest = onClose) {
        Glass(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(tx("Tema Stüdyosu"), fontSize = 20.sp, color = Kz.Ink)
                Text(tx("Kaydedene kadar kasaya yazılmaz."), color = Kz.InkDim, fontSize = 13.sp)
                PRESETS.forEach { p ->
                    val on = draft.shownAccent.equals(p.accent, true) && draft.ghostAccent.equals(p.ghost, true)
                    FilterChip(
                        selected = on,
                        onClick = { draft = draft.copy(accent = p.accent, accentAuto = false, ghostAccent = p.ghost) },
                        label = { Text(tx(p.name)) },
                        leadingIcon = { Box(Modifier.size(14.dp).background(parseHex(p.accent, Color.White), CircleShape)) },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    )
                }
                Text(tx("Cam opaklığı %s", "${(draft.glassOpacity * 100).roundToInt()}%"), color = Kz.Ink)
                Slider(
                    value = draft.glassOpacity,
                    onValueChange = { draft = draft.copy(glassOpacity = it) },
                    valueRange = 0.3f..0.95f,
                    colors = SliderDefaults.colors(thumbColor = parseHex(draft.shownAccent, Color.White), activeTrackColor = parseHex(draft.shownAccent, Color.White)),
                )
                Glass(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Mono("NODE #00418 • XCHACHA20 ACTIVE")
                        Text(tx("Kalkan"), color = Color.Black, fontSize = 12.sp, modifier = Modifier.background(parseHex(draft.shownAccent, Color.White), RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 4.dp))
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    TextButton(onClick = onClose, modifier = Modifier.heightIn(min = 48.dp)) { Text(tx("Vazgeç")) }
                    Button(
                        onClick = { onSave(draft) },
                        enabled = dirty,
                        modifier = Modifier.heightIn(min = 48.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = LocalKz.current.accent, contentColor = Kz.Black),
                    ) { Text(tx("Kaydet")) }
                }
            }
        }
    }
}
