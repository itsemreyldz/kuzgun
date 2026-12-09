package com.kuzgun.browser.ui

// KUZGUN Drop: send this phone's page, some text or a file to the user's computer, and decide on what the
// computer sent. It works over the same network only, and nothing opens, copies or saves by itself.

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.Arrived
import com.kuzgun.browser.DropUi
import com.kuzgun.browser.FileStage
import com.kuzgun.browser.model.DropLogic
import com.kuzgun.browser.model.tx

class DropActions(
    val close: () -> Unit,
    val scan: () -> Unit,
    val connect: (target: String, code: String) -> Unit,
    val sendPage: () -> Unit,
    val sendText: (String) -> Unit,
    val pickFile: () -> Unit,
    val openTab: (Arrived.Tab) -> Unit,
    val copy: (Arrived.Text) -> Unit,
    val accept: (Arrived.Incoming) -> Unit,
    val dismiss: (Arrived) -> Unit,
)

@Composable
fun DropScreen(state: DropUi, canSendPage: Boolean, actions: DropActions) {
    BackHandler(onBack = actions.close)
    val accent = LocalKz.current.accent
    var target by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var text by remember { mutableStateOf("") }

    Column(Modifier.fillMaxSize().background(Kz.Black).systemBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            ToolButton(Icons.AutoMirrored.Filled.ArrowBack, tx("Geri"), tint = Kz.Ink, onClick = actions.close)
            Text(tx("KUZGUN Drop"), color = Kz.Ink, fontSize = 20.sp, modifier = Modifier.semantics { heading() })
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
            if (!state.connected) {
                Text(tx("BİLGİSAYARA BAĞLAN"), color = accent, fontSize = 12.sp, modifier = Modifier.semantics { heading() })
                Text(tx("Bilgisayarda Cihaz Eşitleme > Köprü’de bir kod oluşturup QR kodunu okutun."), color = Kz.InkDim, fontSize = 12.sp)
                Button(onClick = actions.scan, enabled = !state.working, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = accent, contentColor = Kz.Black)) {
                    Text(tx("QR kodu okut"))
                }
                OutlinedTextField(
                    value = target, onValueChange = { target = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    label = { Text(tx("Bağlantı veya adres")) }, placeholder = { Text("kuzgun-mesh://… / 192.168.1.5:50000") },
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = KeyboardType.Uri),
                )
                OutlinedTextField(
                    value = code, onValueChange = { code = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    label = { Text(tx("Kod")) }, supportingText = { Text(tx("Bağlantı kodu içeriyorsa boş bırakın")) },
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false),
                )
                OutlinedButton(onClick = { actions.connect(target, code) }, enabled = !state.working && target.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text(tx("Bağlan")) }
            } else {
                Text(tx("BİLGİSAYARA GÖNDER"), color = accent, fontSize = 12.sp, modifier = Modifier.semantics { heading() })
                Button(onClick = actions.sendPage, enabled = canSendPage && !state.working, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = accent, contentColor = Kz.Black)) {
                    Text(tx("Bu sekmeyi gönder"))
                }
                OutlinedButton(onClick = actions.pickFile, enabled = !state.working, modifier = Modifier.fillMaxWidth()) { Text(tx("Fotoğraf veya dosya gönder")) }
                OutlinedTextField(
                    value = text, onValueChange = { text = it }, modifier = Modifier.fillMaxWidth(), minLines = 2,
                    label = { Text(tx("Bilgisayara gönderilecek metin")) },
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false),
                )
                OutlinedButton(
                    onClick = { actions.sendText(text); text = "" },
                    enabled = text.isNotBlank() && !state.working,
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(tx("Metni gönder")) }
            }

            if (state.items.isNotEmpty()) {
                HorizontalDivider(color = Kz.Line, modifier = Modifier.padding(vertical = 8.dp))
                Text(tx("BİLGİSAYARDAN GELENLER"), color = accent, fontSize = 12.sp, modifier = Modifier.semantics { heading() })
                state.items.forEach { item -> Received(item, actions) }
            }
        }
        Text(
            tx("Yalnız bu ağda ve uçtan uca şifreli. Gelen hiçbir şey kendiliğinden açılmaz, kopyalanmaz ya da kaydedilmez."),
            color = Kz.InkDim, fontSize = 12.sp, modifier = Modifier.padding(12.dp),
        )
    }
}

@Composable
private fun Received(item: Arrived, actions: DropActions) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        when (item) {
            is Arrived.Tab -> {
                Text(item.title.ifBlank { item.url }, color = Kz.Ink, fontSize = 15.sp, maxLines = 2)
                Mono(item.url)
                Row {
                    TextButton(onClick = { actions.openTab(item) }) { Text(tx("Sekmede aç")) }
                    TextButton(onClick = { actions.dismiss(item) }) { Text(tx("Yoksay")) }
                }
            }
            is Arrived.Text -> {
                Text(item.text, color = Kz.Ink, fontSize = 15.sp, maxLines = 6)
                Row {
                    TextButton(onClick = { actions.copy(item) }) { Text(tx("Kopyala")) }
                    TextButton(onClick = { actions.dismiss(item) }) { Text(tx("Yoksay")) }
                }
            }
            is Arrived.Incoming -> {
                Text(item.name, color = Kz.Ink, fontSize = 15.sp, maxLines = 2)
                Text(
                    when (item.stage) {
                        FileStage.Offered -> tx("%s • kabul bekliyor", DropLogic.size(item.size))
                        FileStage.Receiving -> tx("%s • geliyor…", DropLogic.size(item.size))
                        FileStage.Done -> tx("Kaydedildi: %s", item.where.orEmpty())
                        FileStage.Failed -> tx("Dosya eksiksiz gelmedi; hiçbir şey saklanmadı.")
                    },
                    color = Kz.InkDim, fontSize = 12.sp,
                )
                Row {
                    if (item.stage == FileStage.Offered) {
                        TextButton(onClick = { actions.accept(item) }) { Text(tx("Kabul et")) }
                        TextButton(onClick = { actions.dismiss(item) }) { Text(tx("Reddet")) }
                    } else if (item.stage != FileStage.Receiving) {
                        TextButton(onClick = { actions.dismiss(item) }) { Text(tx("Yoksay")) }
                    }
                }
            }
        }
    }
}
