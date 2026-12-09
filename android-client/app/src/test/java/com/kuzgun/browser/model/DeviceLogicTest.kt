package com.kuzgun.browser.model

import android.view.WindowManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DeviceLogicTest {
    @Test
    fun spokenSentencesBecomeCommandsAndNothingElse() {
        assertEquals(VoiceCommand.NewTab, Voice.parse("Yeni sekme."))
        assertEquals(VoiceCommand.Summarize, Voice.parse("Sayfayı özetle"))
        assertEquals(VoiceCommand.CloseTab, Voice.parse("Close tab"))
        assertEquals(VoiceCommand.Search("İstanbul hava durumu"), Voice.parse("Ara İstanbul hava durumu"))
        assertNull(Voice.parse("bugün hava çok güzel"))
        assertNull(Voice.parse("ara   "))
        assertNull(Voice.parse(""))
    }

    @Test
    fun swipesNeedTheirDistanceAndOneDirection() {
        assertEquals(Swipe.Left, Gestures.swipe(-120f, 10f, 80f))
        assertEquals(Swipe.Right, Gestures.swipe(120f, -60f, 80f))
        assertEquals(Swipe.Up, Gestures.swipe(20f, -200f, 80f))
        assertNull(Gestures.swipe(0f, 200f, 80f))
        assertNull(Gestures.swipe(40f, -40f, 80f))
        assertEquals("a", Gestures.neighbour(listOf("a", "b", "c"), "c", 1))
        assertEquals("c", Gestures.neighbour(listOf("a", "b", "c"), "a", -1))
        assertNull(Gestures.neighbour(listOf("a"), "a", 1))
    }

    @Test
    fun onlyTwoSeparateShakesCloseTogetherCount() {
        val shake = ShakeDetector()
        assertFalse(shake.feed(3f, 0))
        assertFalse("the same jolt", shake.feed(3f, 100))
        assertFalse("too weak", shake.feed(1.5f, 500))
        assertTrue(shake.feed(3f, 600))
        assertFalse("resting", shake.feed(3f, 900))
        assertFalse(shake.feed(3f, 5000))
        assertFalse("too long after the first", shake.feed(3f, 7000))
        assertTrue(shake.feed(3f, 7400))
    }

    @Test
    fun versionsAreComparedAsVersions() {
        assertTrue(Releases.isNewer("2.0.0", "1.0.1"))
        assertTrue(Releases.isNewer("1.0.10", "1.0.9"))
        assertTrue(Releases.isNewer("2.0.0", "2.0.0-beta.2"))
        assertTrue(Releases.isNewer("2.0.0-beta.10", "2.0.0-beta.2"))
        assertFalse(Releases.isNewer("2.0.0", "2.0.0"))
        assertFalse(Releases.isNewer("1.9.9", "2.0.0"))
        assertEquals("2.0.0", Releases.parse("""{"version":"2.0.0","notes":"n","platforms":{}}""")?.version)
        assertNull(Releases.parse("""{"version":"../../evil"}"""))
        assertNull(Releases.parse("<html>"))
        assertEquals("KUZGUN_2.0.0_arm64.apk", Releases.apkName("2.0.0", arrayOf("arm64-v8a", "armeabi-v7a")))
        assertNull(Releases.apkName("2.0.0", arrayOf("x86")))
    }

    @Test
    fun screenshotsStayBlockedUnlessTheUserAllowsThem() {
        // The mask is Android's FLAG_SECURE itself, and the default (not allowed) switches it on.
        assertEquals(WindowManager.LayoutParams.FLAG_SECURE, Screenshots.MASK)
        assertEquals(Screenshots.MASK, Screenshots.flags(allowed = false))
        // Allowing them clears the bit; blocking again sets it back.
        assertEquals(0, Screenshots.flags(allowed = true))
        assertEquals(Screenshots.MASK, Screenshots.flags(allowed = !true))
    }
}
