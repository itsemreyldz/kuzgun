package com.kuzgun.browser.ui

// The live camera that reads a QR code. It runs only while this screen is up: leaving it (read,
// back button, another app) unbinds the camera. Frames are decoded on a worker thread and never
// stored or sent anywhere.

import android.os.Handler
import android.os.Looper
import android.util.Size
import androidx.activity.compose.BackHandler
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.kuzgun.browser.model.Qr
import com.kuzgun.browser.model.tx
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@Composable
fun ScanScreen(hint: String, onText: (String) -> Unit, onClose: () -> Unit) {
    BackHandler(onBack = onClose)
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val give = rememberUpdatedState(onText)
    val preview = androidx.compose.runtime.remember { PreviewView(context).apply { scaleType = PreviewView.ScaleType.FILL_CENTER } }

    DisposableEffect(owner) {
        val worker = Executors.newSingleThreadExecutor()
        val done = AtomicBoolean(false)
        val main = Handler(Looper.getMainLooper())
        var provider: ProcessCameraProvider? = null
        val request = ProcessCameraProvider.getInstance(context)
        request.addListener({
            if (done.get()) return@addListener
            val camera = request.get()
            provider = camera
            val analysis = ImageAnalysis.Builder()
                .setResolutionSelector(
                    ResolutionSelector.Builder()
                        .setResolutionStrategy(ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
                        .build(),
                )
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
            analysis.setAnalyzer(worker) { image ->
                try {
                    val plane = image.planes[0]
                    val buffer = plane.buffer
                    val bytes = ByteArray(plane.rowStride * image.height)
                    buffer.get(bytes, 0, minOf(buffer.remaining(), bytes.size))
                    val text = Qr.decodeLuma(bytes, image.width, image.height, plane.rowStride)
                    if (text != null && done.compareAndSet(false, true)) main.post { give.value(text) }
                } finally {
                    image.close()
                }
            }
            val view = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
            runCatching { camera.unbindAll(); camera.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, view, analysis) }
        }, ContextCompat.getMainExecutor(context))
        onDispose {
            done.set(true)
            provider?.unbindAll()
            worker.shutdown()
        }
    }

    Box(Modifier.fillMaxSize().background(Kz.Black)) {
        AndroidView(factory = { preview }, modifier = Modifier.fillMaxSize())
        Box(Modifier.fillMaxWidth().systemBarsPadding().align(Alignment.TopStart)) {
            ToolButton(Icons.Default.Close, tx("Kamerayı kapat"), tint = Kz.Ink, onClick = onClose)
        }
        Text(
            hint, color = Kz.Ink, fontSize = 15.sp, textAlign = TextAlign.Center,
            modifier = Modifier.align(Alignment.BottomCenter).systemBarsPadding().padding(24.dp).background(Kz.Black.copy(alpha = 0.6f)).padding(12.dp),
        )
    }
}
