package com.kuzgun.browser.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class RadialTest {
    @Test fun firstItemIsAtTwelveOClockThenClockwise() {
        val p = Radial.positions(4, 100f)
        assertEquals(0f, p[0].x, 0.001f); assertEquals(-100f, p[0].y, 0.001f)
        assertEquals(100f, p[1].x, 0.001f); assertEquals(0f, p[1].y, 0.001f)
        assertEquals(0f, p[2].x, 0.001f); assertEquals(100f, p[2].y, 0.001f)
        assertEquals(-100f, p[3].x, 0.001f); assertEquals(0f, p[3].y, 0.001f)
    }

    @Test fun pickMatchesSegmentsAndDeadZone() {
        assertEquals(-1, Radial.pick(3f, 3f, 4, 20f))
        assertEquals(0, Radial.pick(0f, -80f, 4, 20f))
        assertEquals(1, Radial.pick(80f, 0f, 4, 20f))
        assertEquals(2, Radial.pick(0f, 80f, 4, 20f))
        assertEquals(3, Radial.pick(-80f, 0f, 4, 20f))
        assertEquals(-1, Radial.pick(80f, 0f, 0, 20f))
    }

    @Test fun clampKeepsRingOnScreen() {
        val c = Radial.clamp(Radial.Point(5f, 5f), 100f, 10f, 400f, 800f)
        assertEquals(110f, c.x, 0.001f); assertEquals(110f, c.y, 0.001f)
        val d = Radial.clamp(Radial.Point(399f, 799f), 100f, 10f, 400f, 800f)
        assertEquals(290f, d.x, 0.001f); assertEquals(690f, d.y, 0.001f)
    }

    @Test fun clampOnTinyScreenDoesNotCrash() {
        val c = Radial.clamp(Radial.Point(50f, 50f), 100f, 10f, 80f, 80f)
        assertTrue(abs(c.x - 110f) < 0.001f && abs(c.y - 110f) < 0.001f)
    }
}
