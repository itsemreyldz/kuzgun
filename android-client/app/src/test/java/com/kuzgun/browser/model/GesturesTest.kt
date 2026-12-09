package com.kuzgun.browser.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GesturesTest {
    @Test
    fun aSwipeAcrossTheAddressBarNeedsAQuarterOfItsWidth() {
        // Left goes to the next tab, right to the one before.
        assertEquals(1, Gestures.barSwipe(dx = -100f, dy = 4f, width = 400f))
        assertEquals(-1, Gestures.barSwipe(dx = 100f, dy = -4f, width = 400f))
        assertNull(Gestures.barSwipe(dx = -99f, dy = 0f, width = 400f))
        assertNull(Gestures.barSwipe(dx = 99f, dy = 0f, width = 400f))
    }

    @Test
    fun aMostlyVerticalOrZeroWidthDragIsNotASwipe() {
        assertNull(Gestures.barSwipe(dx = -120f, dy = 130f, width = 400f))
        assertNull(Gestures.barSwipe(dx = -120f, dy = 0f, width = 0f))
    }

    @Test
    fun aTouchBecomesADragOnlyPastTheTouchSlop() {
        // Under the slop it is still a tap (the field may take focus); past it, a drag the field must not see.
        assertFalse(Gestures.isDrag(dx = 5f, dy = 5f, slop = 8f))
        assertTrue(Gestures.isDrag(dx = -9f, dy = 0f, slop = 8f))
        assertTrue(Gestures.isDrag(dx = 0f, dy = 9f, slop = 8f))
        assertTrue(Gestures.isDrag(dx = 6f, dy = 6f, slop = 8f))
    }
}
