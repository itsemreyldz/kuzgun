package com.kuzgun.browser.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class QrTest {
    private val link = "kuzgun-sync://192.168.1.20:51234#7K3M9QX2WV8RTB4HD5NA"

    /** What a camera hands over: brightness per pixel, the symbol scaled up with a quiet zone. */
    private fun luma(text: String, scale: Int = 6): Triple<ByteArray, Int, Int> {
        val modules = Qr.encode(text)
        val side = (modules.size + 8) * scale
        val bytes = ByteArray(side * side) { 0xFF.toByte() }
        for (y in 0 until side) for (x in 0 until side) {
            val mx = x / scale - 4
            val my = y / scale - 4
            if (mx in modules.indices && my in modules.indices && modules[my][mx]) bytes[y * side + x] = 0
        }
        return Triple(bytes, side, side)
    }

    @Test
    fun theSymbolOfALinkIsReadBack() {
        val (bytes, w, h) = luma(link)
        assertEquals(link, Qr.decodeLuma(bytes, w, h))
    }

    @Test
    fun aFrameWithRowPaddingIsReadToo() {
        // Cameras pad each row: the stride is wider than the picture.
        val (bytes, w, h) = luma(link)
        val stride = w + 24
        val padded = ByteArray(stride * h) { 0x80.toByte() }
        for (y in 0 until h) System.arraycopy(bytes, y * w, padded, y * stride, w)
        assertEquals(link, Qr.decodeLuma(padded, w, h, stride))
    }

    @Test
    fun aBlankFrameHasNoCode() {
        assertNull(Qr.decodeLuma(ByteArray(300 * 300) { 0xFF.toByte() }, 300, 300))
    }

    @Test
    fun theSymbolIsSquareWithDarkCorners() {
        val modules = Qr.encode(link)
        assertEquals(modules.size, modules.first().size)
        // The finder pattern: dark corner modules at the top left, top right and bottom left.
        assertEquals(listOf(true, true, true), listOf(modules[0][0], modules[0][modules.size - 1], modules[modules.size - 1][0]))
    }

    @Test
    fun onlyAKuzgunSyncLinkIsAPairingLink() {
        assertEquals(link, Qr.pairingLink("  $link\n"))
        listOf(
            "https://example.com/", "kuzgun-mesh://192.168.1.20:5000#ABCD", "kuzgun-sync://192.168.1.20:5000",
            "kuzgun-sync://#ABCD", "kuzgun-sync://192.168.1.20:5000#", "javascript:alert(1)", "",
        ).forEach { assertNull(it, Qr.pairingLink(it)) }
    }
}
