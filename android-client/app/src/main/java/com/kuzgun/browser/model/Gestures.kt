package com.kuzgun.browser.model

import kotlin.math.abs

enum class Swipe { Left, Right, Up }

object Gestures {
    /** The direction of a finished drag, or `null` when it went too short a way. */
    fun swipe(dx: Float, dy: Float, threshold: Float): Swipe? = when {
        abs(dx) >= threshold && abs(dx) > abs(dy) -> if (dx < 0) Swipe.Left else Swipe.Right
        -dy >= threshold && abs(dy) >= abs(dx) -> Swipe.Up
        else -> null
    }

    /**
     * A drag across the address bar: `1` (next tab) for a swipe left, `-1` for a swipe right, `null` when it
     * went less than a quarter of the bar's [width] or was mostly vertical.
     */
    fun barSwipe(dx: Float, dy: Float, width: Float): Int? = when {
        width <= 0f || abs(dx) < width * 0.25f || abs(dx) <= abs(dy) -> null
        dx < 0 -> 1
        else -> -1
    }

    /** Whether a touch that has moved by (`dx`, `dy`) is a drag rather than a tap, given the system's touch [slop]. */
    fun isDrag(dx: Float, dy: Float, slop: Float): Boolean = dx * dx + dy * dy > slop * slop

    /** The tab [step] places from [current], going round at the ends. */
    fun neighbour(ids: List<String>, current: String?, step: Int): String? {
        val at = ids.indexOf(current)
        return if (at < 0 || ids.size < 2) null else ids[Math.floorMod(at + step, ids.size)]
    }
}

/** Two hard shakes close together. Walking or putting the phone down is one jolt at most. */
class ShakeDetector(
    private val threshold: Float = 2.7f,
    private val gapMs: Long = 250,
    private val windowMs: Long = 1200,
    private val restMs: Long = 2000,
) {
    private var firstAt: Long? = null
    private var firedAt: Long? = null

    /** [force] is the acceleration in g. `true` exactly when the second shake lands. */
    fun feed(force: Float, atMs: Long): Boolean {
        if (force < threshold) return false
        firedAt?.let { if (atMs - it < restMs) return false }
        val first = firstAt
        if (first == null || atMs - first > windowMs) {
            firstAt = atMs
            return false
        }
        if (atMs - first < gapMs) return false
        firstAt = null
        firedAt = atMs
        return true
    }
}
