package com.kuzgun.browser.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DropLogicTest {
    private val link = "kuzgun-mesh://192.168.1.20:51234#7K3M9QX2WV8RTB4HD5NA"

    @Test
    fun onlyAKuzgunMeshLinkIsADropLink() {
        assertEquals(link, Qr.dropLink("  $link\n"))
        listOf(
            "https://example.com/", "kuzgun-sync://192.168.1.20:5000#ABCD", "kuzgun-mesh://192.168.1.20:5000",
            "kuzgun-mesh://#ABCD", "kuzgun-mesh://192.168.1.20:5000#", "javascript:alert(1)", "",
        ).forEach { assertNull(it, Qr.dropLink(it)) }
    }

    @Test
    fun aSyncLinkIsNotADropLinkAndTheOtherWayRound() {
        assertNull(Qr.pairingLink(link))
        assertNull(Qr.dropLink("kuzgun-sync://192.168.1.20:5000#ABCD"))
    }

    @Test
    fun sharedTextThatIsJustAWebAddressIsATabAndAnythingElseIsText() {
        assertEquals(DropLogic.Shared.Tab("https://a.example/x?q=1"), DropLogic.shared("  https://a.example/x?q=1 \n"))
        assertEquals(DropLogic.Shared.Text("bak: https://a.example/"), DropLogic.shared("bak: https://a.example/"))
        assertEquals(DropLogic.Shared.Text("javascript:alert(1)"), DropLogic.shared("javascript:alert(1)"))
        assertEquals(DropLogic.Shared.Text("file:///sdcard/x"), DropLogic.shared("file:///sdcard/x"))
        assertNull(DropLogic.shared("   "))
    }

    @Test
    fun aSharedTextIsCutAtTheLimitTheComputerAccepts() {
        val long = "a".repeat(DropLogic.MAX_TEXT + 500)
        assertEquals(DropLogic.MAX_TEXT, (DropLogic.shared(long) as DropLogic.Shared.Text).text.length)
    }

    @Test
    fun aNameFromAnotherAppCannotLeaveItsFolder() {
        assertEquals("resim.jpg", DropLogic.fileName("resim.jpg"))
        assertEquals("passwd", DropLogic.fileName("../../etc/passwd"))

        assertEquals("paylaşılan", DropLogic.fileName(""))
        assertEquals("paylaşılan", DropLogic.fileName(".."))
        assertFalse(DropLogic.fileName("x\u0000y:z*?.png").any { it in "\u0000:*?\"<>|/\\" })
        assertTrue(DropLogic.fileName("a".repeat(400) + ".jpg").length <= 255)
    }

    @Test
    fun sizesAreShownInMegabytesOrKilobytes() {
        assertEquals("2.5 MB", DropLogic.size(2_500_000))
        assertEquals("1 KB", DropLogic.size(10))
        assertEquals("120 KB", DropLogic.size(120_000))
    }
}
