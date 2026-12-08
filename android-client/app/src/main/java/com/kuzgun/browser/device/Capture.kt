package com.kuzgun.browser.device

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.media.ExifInterface
import android.net.Uri
import androidx.core.content.FileProvider
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Photos come from the phone's camera app, so KUZGUN needs no camera permission.
 * The picture lands in the app's own cache and is deleted as soon as it is read.
 */
object Capture {
    private const val LONGEST_SIDE = 2000

    private fun target(context: Context) = File(File(context.cacheDir, "capture").apply { mkdirs() }, "shot.jpg")

    /** Where the camera app should write. */
    fun destination(context: Context): Uri =
        FileProvider.getUriForFile(context, "${context.packageName}.files", target(context).apply { delete() })

    /** The taken picture, upright; the file is gone afterwards. */
    fun take(context: Context): Bitmap? {
        val file = target(context)
        if (!file.exists()) return null
        return try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / sample > LONGEST_SIDE) sample *= 2
            val raw = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
            val degrees = when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 0)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
            if (degrees == 0f) raw else Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, Matrix().apply { postRotate(degrees) }, true)
        } finally {
            file.delete()
        }
    }

    /** The text of a QR code in the picture. */
    fun qr(picture: Bitmap): String? {
        val pixels = IntArray(picture.width * picture.height)
        picture.getPixels(pixels, 0, picture.width, 0, 0, picture.width, picture.height)
        val source = BinaryBitmap(HybridBinarizer(RGBLuminanceSource(picture.width, picture.height, pixels)))
        val hints = mapOf(DecodeHintType.TRY_HARDER to true, DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE))
        return runCatching { QRCodeReader().decode(source, hints).text }.getOrNull()
    }

    /** A one-page A4 PDF of the picture. */
    fun pdf(picture: Bitmap): ByteArray {
        val wide = picture.width > picture.height
        val width = if (wide) 842 else 595
        val height = if (wide) 595 else 842
        val document = PdfDocument()
        val page = document.startPage(PdfDocument.PageInfo.Builder(width, height, 1).create())
        val scale = minOf(width.toFloat() / picture.width, height.toFloat() / picture.height)
        val w = picture.width * scale
        val h = picture.height * scale
        page.canvas.drawBitmap(picture, null, RectF((width - w) / 2, (height - h) / 2, (width + w) / 2, (height + h) / 2), null)
        document.finishPage(page)
        return ByteArrayOutputStream().also { document.writeTo(it); document.close() }.toByteArray()
    }
}
