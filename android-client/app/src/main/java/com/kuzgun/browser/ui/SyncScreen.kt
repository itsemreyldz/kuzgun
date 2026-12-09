package com.kuzgun.browser.ui

// Device sync: this phone opens a pairing window (a QR code and a one-time code) for another
// device to join, or joins another device by reading its QR code or typing what it shows.

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.SyncUi
import com.kuzgun.browser.model.Qr
import com.kuzgun.browser.model.tx

class SyncActions(
    val close: () -> Unit,
    val host: () -> Unit,
    val stopHosting: () -> Unit,
    val scan: () -> Unit,
    val join: (target: String, code: String) -> Unit,
)

@Composable
fun SyncScreen(state: SyncUi, actions: SyncActions) {
    BackHandler(onBack = actions.close)
    var target by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    val accent = LocalKz.current.accent

    Column(Modifier.fillMaxSize().background(Kz.Black).systemBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            ToolButton(Icons.AutoMirrored.Filled.ArrowBack, tx("Geri"), tint = Kz.Ink, onClick = actions.close)
            Text(tx("Cihaz Eşitleme"), color = Kz.Ink, fontSize = 20.sp, modifier = Modifier.semantics { heading() })
        }
        HorizontalDivider(color = Kz.Line)
        if (state.working) LinearProgressIndicator(Modifier.fillMaxWidth(), color = accent)
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            state.notice?.let {
                Text(it, color = if (state.failed) LocalKz.current.ghost else accent, fontSize = 14.sp, modifier = Modifier.semantics { contentDescription = it })
            }

            Text(tx("AYNI AĞDA • BU TELEFONDAN BAŞLAT"), color = accent, fontSize = 12.sp, modifier = Modifier.semantics { heading() })
            val offer = state.offer
            if (offer == null) {
                Button(onClick = actions.host, enabled = !state.working, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = accent, contentColor = Kz.Black)) {
                    Text(tx("Eşleştirme kodu oluştur"))
                }
            } else {
                QrView(offer.link, tx("Eşleştirme QR kodu"))
                Mono(tx("KOD"))
                Text(offer.code, color = Kz.Ink, fontFamily = FontFamily.Monospace, fontSize = 16.sp)
                Mono(tx("ADRES"))
                Text(offer.address, color = Kz.Ink, fontFamily = FontFamily.Monospace, fontSize = 14.sp)
                Text(
                    tx("Diğer cihazda Cihaz Eşitleme’yi açıp bu QR kodunu okutun ya da adresi ve kodu yazın. Kod tek kullanımlık, %d dakika geçerli.", offer.expiresInSeconds.toInt() / 60),
                    color = Kz.InkDim, fontSize = 12.sp,
                )
                OutlinedButton(onClick = actions.stopHosting, modifier = Modifier.fillMaxWidth()) { Text(tx("İptal")) }
            }

            HorizontalDivider(color = Kz.Line, modifier = Modifier.padding(vertical = 8.dp))
            Text(tx("AYNI AĞDA • DİĞER CİHAZA BAĞLAN"), color = accent, fontSize = 12.sp, modifier = Modifier.semantics { heading() })
            OutlinedButton(onClick = actions.scan, enabled = !state.working, modifier = Modifier.fillMaxWidth()) { Text(tx("QR kodu okut")) }
            OutlinedTextField(
                value = target, onValueChange = { target = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                label = { Text(tx("Bağlantı veya adres")) }, placeholder = { Text("kuzgun-sync://… / 192.168.1.5:50000") },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(autoCorrectEnabled = false, keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri),
            )
            OutlinedTextField(
                value = code, onValueChange = { code = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                label = { Text(tx("Kod")) }, supportingText = { Text(tx("Bağlantı kodu içeriyorsa boş bırakın")) },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(autoCorrectEnabled = false),
            )
            Button(
                onClick = { actions.join(target, code) }, enabled = !state.working && target.isNotBlank(), modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = accent, contentColor = Kz.Black),
            ) { Text(tx("Bağlan ve eşitle")) }
        }
        Text(
            tx("Yer imleri, parolalar ve ayarlar eşitlenir; geçmiş asla. Çakışmada yeni olan kalır."),
            color = Kz.InkDim, fontSize = 12.sp, modifier = Modifier.padding(12.dp),
        )
    }
}

/** Black on white whatever the theme: cameras need the contrast. */
@Composable
private fun QrView(text: String, label: String) {
    val modules = remember(text) { Qr.encode(text) }
    Canvas(Modifier.size(220.dp).semantics { contentDescription = label }) {
        val quiet = 4
        val unit = size.width / (modules.size + quiet * 2)
        drawRect(Color.White, size = size)
        modules.forEachIndexed { y, row ->
            row.forEachIndexed { x, dark ->
                if (dark) drawRect(Color.Black, Offset((x + quiet) * unit, (y + quiet) * unit), Size(unit + 0.5f, unit + 0.5f))
            }
        }
    }
}
