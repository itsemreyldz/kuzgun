package com.kuzgun.browser.ui

// Kept documents: scanned pages and pages saved for offline reading. They are
// decrypted into memory only.

import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.Os
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.DocumentScanner
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kuzgun.browser.OpenDocument
import com.kuzgun.browser.model.tx
import java.io.File
import java.io.FileOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import uniffi.core_vault.DocumentRecord

@Composable
fun DocumentList(
    documents: List<DocumentRecord>,
    onRead: (DocumentRecord) -> Unit,
    onRemove: (String) -> Unit,
    onScan: () -> Unit,
    onClose: () -> Unit,
) {
    BackHandler(onBack = onClose)
    var doomed by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().background(Kz.Black).systemBarsPadding().padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(tx("Belgeler"), color = Kz.Ink, fontSize = 20.sp, modifier = Modifier.weight(1f))
            ToolButton(Icons.Default.DocumentScanner, tx("Belge tara"), onClick = onScan)
            ToolButton(Icons.Default.Close, tx("Kapat"), onClick = onClose)
        }
        if (documents.isEmpty()) {
            Text(tx("Henüz belge yok. Bir belge tarayın veya bir sayfayı çevrimdışı kaydedin."), color = Kz.InkDim, modifier = Modifier.padding(vertical = 24.dp))
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(documents, key = { it.id }) { document ->
                Glass(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClickLabel = tx("Aç")) { onRead(document) }) {
                    Row(Modifier.padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(document.name, color = Kz.Ink, maxLines = 2, fontSize = 14.sp)
                            Mono("${(document.size / 1024uL).toLong()} KB")
                        }
                        if (doomed == document.id) {
                            TextButton(onClick = { doomed = null; onRemove(document.id) }) { Text(tx("Kalıcı sil"), color = LocalKz.current.ghost) }
                        } else {
                            ToolButton(Icons.Default.Delete, tx("Sil")) { doomed = document.id }
                        }
                    }
                }
            }
        }
    }
}

/** A PDF the system can draw, without leaving a readable file behind. */
private class Pages(bytes: ByteArray, cache: File) {
    private val source: ParcelFileDescriptor = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        // A file that only exists in memory.
        val memory = Os.memfd_create("document", 0)
        FileOutputStream(memory).write(bytes)
        ParcelFileDescriptor.dup(memory).also { Os.close(memory) }
    } else {
        // Older phones: unlinked the moment it is opened.
        val file = File.createTempFile("document", null, cache)
        file.writeBytes(bytes)
        ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).also { file.delete() }
    }
    private val renderer = PdfRenderer(source)
    private val oneAtATime = Mutex()
    val count = renderer.pageCount

    suspend fun draw(index: Int, width: Int): Bitmap? = oneAtATime.withLock {
        withContext(Dispatchers.Default) {
            runCatching {
                renderer.openPage(index).use { page ->
                    val bitmap = Bitmap.createBitmap(width, width * page.height / page.width, Bitmap.Config.ARGB_8888)
                    bitmap.eraseColor(android.graphics.Color.WHITE)
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    bitmap
                }
            }.getOrNull()
        }
    }

    fun close() {
        runCatching { renderer.close() }
        runCatching { source.close() }
    }
}

@Composable
fun DocumentReader(document: OpenDocument, onClose: () -> Unit) {
    BackHandler(onBack = onClose)
    val context = LocalContext.current
    val pages = remember(document) { runCatching { Pages(document.bytes, context.cacheDir) }.getOrNull() }
    DisposableEffect(pages) { onDispose { pages?.close() } }
    val width = context.resources.displayMetrics.widthPixels.coerceAtMost(1600)
    Column(Modifier.fillMaxSize().background(Kz.Black).systemBarsPadding()) {
        Row(Modifier.padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(document.name, color = Kz.Ink, maxLines = 1, modifier = Modifier.weight(1f))
            ToolButton(Icons.Default.Close, tx("Kapat"), onClick = onClose)
        }
        if (pages == null) {
            Text(tx("Belge gösterilemiyor."), color = Kz.InkDim, modifier = Modifier.padding(16.dp))
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items((0 until pages.count).toList()) { index ->
                    val bitmap by produceState<Bitmap?>(null, pages, index) { value = pages.draw(index, width) }
                    bitmap?.let {
                        Image(it.asImageBitmap(), contentDescription = tx("Sayfa %s", (index + 1).toString()), Modifier.fillMaxWidth(), contentScale = ContentScale.FillWidth)
                    }
                }
            }
        }
    }
}
