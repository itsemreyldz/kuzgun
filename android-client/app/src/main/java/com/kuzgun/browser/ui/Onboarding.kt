package com.kuzgun.browser.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.model.DecoyKind
import com.kuzgun.browser.model.Input
import com.kuzgun.browser.model.Settings

private const val TAGLINE = "İz Bırakma. Görünmez Kal."
private const val TAGLINE_EN = "Zero Trace. Pure Speed."
private val STEPS = listOf("Hoş geldiniz", "Gizlilik", "Ana parola")

@Composable
fun OnboardingScreen(busy: Boolean, error: String?, onCreate: (String, Settings) -> Unit) {
    var step by rememberSaveable { mutableIntStateOf(0) }
    var shield by rememberSaveable { mutableStateOf(true) }
    var cookies by rememberSaveable { mutableStateOf(true) }
    var fingerprint by rememberSaveable { mutableStateOf(true) }
    var autoUpdate by rememberSaveable { mutableStateOf(true) } // on by default
    var decoy by rememberSaveable { mutableStateOf(DecoyKind.News) }
    var pw by rememberSaveable { mutableStateOf("") }
    var pw2 by rememberSaveable { mutableStateOf("") }
    var ack by rememberSaveable { mutableStateOf(false) }

    val problem = if (pw.isEmpty()) null else Input.passwordProblem(pw)
    val mismatch = pw2.isNotEmpty() && pw != pw2
    val canCreate = pw.isNotEmpty() && problem == null && pw == pw2 && ack && !busy

    Box(Modifier.fillMaxSize().systemBarsPadding().imePadding(), contentAlignment = Alignment.Center) {
        Glass(Modifier.padding(16.dp).fillMaxWidth().heightIn(max = 760.dp)) {
            Column(
                Modifier.verticalScroll(rememberScrollState()).padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Mono("KUZGUN OS • KURULUM ${step + 1}/${STEPS.size} • ${STEPS[step]}", color = LocalKz.current.accent)
                when (step) {
                    0 -> {
                        Text(TAGLINE, fontSize = 28.sp, color = Kz.Ink)
                        Mono(TAGLINE_EN)
                        Text(
                            "Her şey cihazınızda: kasanız Argon2id ve XChaCha20-Poly1305 ile şifrelenir; sunucu, hesap veya telemetri yoktur.",
                            color = Kz.InkDim,
                        )
                        Text(
                            "Kalkan varsayılan açıktır: izleyiciler, reklamlar, üçüncü taraf çerezler ve parmak izi denemeleri engellenir.",
                            color = Kz.InkDim,
                        )
                    }

                    1 -> {
                        Text("Gizlilik varsayılanları", fontSize = 20.sp, color = Kz.Ink)
                        SwitchRow("Kalkan", shield, { shield = it }, "Reklam ve izleyici engelleme")
                        SwitchRow("Üçüncü taraf çerezleri engelle", cookies, { cookies = it })
                        SwitchRow("Parmak izi koruması", fingerprint, { fingerprint = it })
                        SwitchRow("Otomatik güncelleme", autoUpdate, { autoUpdate = it }, "İmzalı filtre listesi (önerilir)")
                        Text("Hayalet Mod kılığı", color = Kz.Ink)
                        listOf(DecoyKind.News to "Haber tarayıcısı", DecoyKind.Weather to "Hava durumu").forEach { (kind, label) ->
                            Row(
                                Modifier.fillMaxWidth().heightIn(min = 48.dp)
                                    .selectable(selected = decoy == kind, role = Role.RadioButton, onClick = { decoy = kind }),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                RadioButton(selected = decoy == kind, onClick = null)
                                Text(label, Modifier.padding(start = 12.dp), color = Kz.Ink)
                            }
                        }
                    }

                    else -> {
                        Text("Ana parolanızı belirleyin", fontSize = 20.sp, color = Kz.Ink)
                        Text(
                            "Parola yalnızca bu cihazda kullanılır. Kurtarma yolu yoktur — kaybederseniz kasa açılamaz.",
                            color = LocalKz.current.ghost,
                        )
                        PasswordField("Ana parola", pw, { pw = it }, error = problem)
                        PasswordField("Parolayı doğrulayın", pw2, { pw2 = it }, error = if (mismatch) "Parolalar eşleşmiyor." else null)
                        Row(
                            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                                .selectable(selected = ack, role = Role.Checkbox, onClick = { ack = !ack }),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(
                                checked = ack,
                                onCheckedChange = null,
                                colors = CheckboxDefaults.colors(checkedColor = LocalKz.current.accent, checkmarkColor = Kz.Black),
                            )
                            Text(
                                "Parolamı kaybedersem verilerimin kurtarılamayacağını anlıyorum.",
                                Modifier.padding(start = 12.dp),
                                color = Kz.Ink,
                                fontSize = 14.sp,
                            )
                        }
                        if (error != null) Text(error, color = LocalKz.current.ghost)
                        Button(
                            onClick = {
                                onCreate(pw, Settings(autoUpdate, shield, cookies, fingerprint, decoy))
                                pw2 = ""
                            },
                            enabled = canCreate,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = LocalKz.current.accent, contentColor = Kz.Black),
                        ) {
                            Text(if (busy) "Kasa oluşturuluyor… (Argon2id · 64 MB)" else "Kasayı oluştur")
                        }
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = { step-- }, enabled = step > 0 && !busy, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text("Geri")
                    }
                    if (step < STEPS.lastIndex) {
                        Button(
                            onClick = { step++ },
                            modifier = Modifier.heightIn(min = 48.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = LocalKz.current.accent, contentColor = Kz.Black),
                        ) { Text(if (step == 0) "Başla" else "Devam") }
                    }
                }
            }
        }
    }
}

@Composable
fun UnlockScreen(busy: Boolean, error: String?, onUnlock: (String) -> Unit) {
    var pw by rememberSaveable { mutableStateOf("") }
    Box(Modifier.fillMaxSize().systemBarsPadding().imePadding(), contentAlignment = Alignment.Center) {
        Glass(Modifier.padding(16.dp).fillMaxWidth()) {
            Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text("KUZGUN", fontSize = 26.sp, color = Kz.Ink)
                Text(TAGLINE, color = Kz.InkDim)
                PasswordField("Ana parola", pw, { pw = it }, error = error, onDone = { if (pw.isNotEmpty() && !busy) { onUnlock(pw); pw = "" } })
                Button(
                    onClick = { onUnlock(pw); pw = "" },
                    enabled = pw.isNotEmpty() && !busy,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = LocalKz.current.accent, contentColor = Kz.Black),
                ) { Text(if (busy) "Açılıyor… (Argon2id)" else "Kasayı aç") }
            }
        }
    }
}

@Composable
private fun PasswordField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    error: String? = null,
    onDone: (() -> Unit)? = null,
) {
    var visible by rememberSaveable { mutableStateOf(false) }
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        isError = error != null,
        supportingText = error?.let { { Text(it) } },
        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
            keyboardType = KeyboardType.Password,
            imeAction = if (onDone != null) androidx.compose.ui.text.input.ImeAction.Done else androidx.compose.ui.text.input.ImeAction.Next,
            autoCorrectEnabled = false,
        ),
        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { onDone?.invoke() }),
        trailingIcon = {
            TextButton(onClick = { visible = !visible }, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(if (visible) "Gizle" else "Göster", fontSize = 12.sp)
            }
        },
        modifier = Modifier.fillMaxWidth(),
    )
}
