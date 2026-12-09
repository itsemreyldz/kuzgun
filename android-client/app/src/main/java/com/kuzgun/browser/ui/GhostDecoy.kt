package com.kuzgun.browser.ui

import com.kuzgun.browser.model.mark
import com.kuzgun.browser.model.tx
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.BorderStroke
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.model.DecoyKind
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.delay

private val Paper = Color(0xFFF6F5F2)
private val InkDark = Color(0xFF1C1917)
private val InkSoft = Color(0xFF57534E) // 7.5:1 on Paper
private val RuleLine = Color(0xFFD6D3D1)
private val Brick = Color(0xFF991B1B)

private data class Article(val tag: String, val title: String, val body: String)

// Evergreen explainers on purpose: no claims about current events, no invented readings.
private val ARTICLES = listOf(
    Article(mark("Yaşam"), mark("Evde su tasarrufu için 10 pratik öneri"), mark("Dişlerinizi fırçalarken musluğu kapatmak, bulaşık makinesini tam dolu çalıştırmak ve damlayan muslukları onarmak, yıl boyunca yüzlerce litre suyu korur.")),
    Article(mark("Sağlık"), mark("Uykunuzu düzene sokmanın sade yolları"), mark("Her gün aynı saatte uyanmak, akşam geç saatlerde ekran ışığını azaltmak ve yatak odasını serin tutmak uyku kalitesini belirgin biçimde artırabilir.")),
    Article(mark("Bahçe"), mark("Küçük bahçelerde yetişen kolay sebzeler"), mark("Marul, roka, fesleğen ve cherry domates; saksıda da rahatça yetişir. Güneş alan bir balkon ve düzenli sulama çoğu zaman yeterlidir.")),
    Article(mark("Teknoloji"), mark("Pil ömrünü uzatmak için telefon alışkanlıkları"), mark("Şarjı sürekli yüzde yüze çıkarmamak, aşırı sıcaktan kaçınmak ve kullanılmayan uygulamaları kapatmak pilin yıllar içindeki yıpranmasını yavaşlatır.")),
    Article(mark("Seyahat"), mark("Yürüyüş rotası seçerken dikkat edilecekler"), mark("Hava koşullarını önceden kontrol edin, yeterli su alın ve rahat bir ayakkabı giyin. Rotanızı bir yakınınızla paylaşmak her zaman iyi bir fikirdir.")),
)

private val CITIES = listOf("İstanbul", "Ankara", "İzmir", "Bursa", "Antalya", "Trabzon")

/**
 * Ghost Mode cover story: an ordinary light news / weather reader.
 * Leave it with Ctrl+Shift+X (hardware keyboard) or by long-pressing the masthead.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun GhostDecoy(kind: DecoyKind, onExit: () -> Unit) {
    var now by remember { mutableStateOf(Date()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000)
            now = Date()
        }
    }
    val date = remember(now) { SimpleDateFormat("EEEE, d MMMM yyyy", Locale.getDefault()).format(now) }
    val year = remember(now) { Calendar.getInstance().apply { time = now }.get(Calendar.YEAR) }
    val title = if (kind == DecoyKind.News) tx("Günün Haberleri") else tx("Hava Durumu")

    val reader = tx("Haber okuyucu")
    Column(Modifier.fillMaxSize().background(Paper).systemBarsPadding().semantics { contentDescription = reader }) {
        Surface(color = Color.White, border = BorderStroke(1.dp, RuleLine)) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    title,
                    color = InkDark,
                    fontFamily = FontFamily.Serif,
                    fontWeight = FontWeight.Bold,
                    fontSize = 22.sp,
                    modifier = Modifier.combinedClickable(onClick = {}, onLongClick = onExit),
                )
                Text(date, color = InkSoft, fontSize = 12.sp)
            }
        }
        if (kind == DecoyKind.News) {
            LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)) {
                items(ARTICLES, key = { it.title }) { a ->
                    Column(Modifier.fillMaxWidth().padding(vertical = 14.dp)) {
                        Text(tx(a.tag).uppercase(com.kuzgun.browser.model.Lang.locale), color = Brick, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp)
                        Text(tx(a.title), color = InkDark, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 19.sp, modifier = Modifier.padding(top = 4.dp))
                        Text(tx(a.body), color = InkSoft, fontSize = 15.sp, modifier = Modifier.padding(top = 4.dp))
                    }
                    androidx.compose.material3.HorizontalDivider(color = RuleLine)
                }
                item { Text(tx("© %s Tüm hakları saklıdır.", year.toString()), color = InkSoft, fontSize = 12.sp, modifier = Modifier.padding(vertical = 16.dp)) }
            }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item { Text(tx("Şehir seçin"), color = InkDark, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold, fontSize = 20.sp) }
                items(CITIES, key = { it }) { city ->
                    Surface(color = Color.White, border = BorderStroke(1.dp, RuleLine), shape = RoundedCornerShape(10.dp)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp)) {
                            Text(city, color = InkDark, fontWeight = FontWeight.Medium)
                            Text(tx("Tahmin yükleniyor…"), color = InkSoft, fontSize = 13.sp)
                        }
                    }
                }
                item { Text(tx("Veriler alınamıyorsa bağlantınızı kontrol edip sayfayı yenileyin."), color = InkSoft, fontSize = 13.sp) }
            }
        }
    }
}
