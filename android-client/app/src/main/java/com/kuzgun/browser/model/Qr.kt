package com.kuzgun.browser.model

import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.EncodeHintType
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel

/** QR codes without any Android class, so the tests run on the JVM. */
object Qr {
    private const val SCHEME = "kuzgun-sync://"
    private const val DROP_SCHEME = "kuzgun-mesh://"
    private val hints = mapOf(DecodeHintType.TRY_HARDER to true, DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE))

    /** The symbol for [text]: `true` is a dark module. Square, without the quiet zone (the screen adds it). */
    fun encode(text: String): List<BooleanArray> {
        val matrix = QRCodeWriter().encode(
            text, BarcodeFormat.QR_CODE, 0, 0,
            mapOf(EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M, EncodeHintType.MARGIN to 0),
        )
        return List(matrix.height) { y -> BooleanArray(matrix.width) { x -> matrix[x, y] } }
    }

    /** The text of the QR code in a camera frame's brightness plane (row stride [rowStride]); `null` if none. */
    fun decodeLuma(luma: ByteArray, width: Int, height: Int, rowStride: Int = width): String? {
        val source = PlanarYUVLuminanceSource(luma, rowStride, height, 0, 0, width, height, false)
        return read(BinaryBitmap(HybridBinarizer(source)))
    }

    /** The text of the QR code in ARGB [pixels] (a photograph). */
    fun decodePixels(pixels: IntArray, width: Int, height: Int): String? =
        read(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(width, height, pixels))))

    private fun read(bitmap: BinaryBitmap): String? = runCatching { QRCodeReader().decode(bitmap, hints).text }.getOrNull()

    /** A device pairing link (`kuzgun-sync://ip:port#code`); anything else a QR code can carry is not one. */
    fun pairingLink(text: String): String? = linkWith(text, SCHEME)

    /** The link of a bridge the computer hosts for KUZGUN Drop (`kuzgun-mesh://ip:port#code`). */
    fun dropLink(text: String): String? = linkWith(text, DROP_SCHEME)

    private fun linkWith(text: String, scheme: String): String? {
        val link = text.trim()
        if (!link.startsWith(scheme)) return null
        val rest = link.removePrefix(scheme)
        return link.takeIf { '#' in rest && !rest.startsWith('#') && !rest.endsWith('#') }
    }
}
