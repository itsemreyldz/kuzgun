package com.kuzgun.browser.model

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.sin

/** Geometry of the radial command ring (mirrors shared-ui/src/lib/radial.ts). */
object Radial {
    data class Point(val x: Float, val y: Float)

    /** Item centres on a circle, first at 12 o'clock, clockwise. */
    fun positions(count: Int, radius: Float): List<Point> = List(count) { i ->
        val a = -PI / 2 + 2 * PI * i / count
        Point((cos(a) * radius).toFloat(), (sin(a) * radius).toFloat())
    }

    /** Segment under an offset from the centre, or -1 inside the dead zone. */
    fun pick(dx: Float, dy: Float, count: Int, deadZone: Float): Int {
        if (count <= 0 || hypot(dx, dy) < deadZone) return -1
        var a = atan2(dy.toDouble(), dx.toDouble()) + PI / 2
        a = ((a % (2 * PI)) + 2 * PI) % (2 * PI)
        val seg = 2 * PI / count
        return floor((a + seg / 2) / seg).toInt() % count
    }

    /** Keep the whole ring on screen. */
    fun clamp(p: Point, radius: Float, margin: Float, width: Float, height: Float): Point {
        val m = radius + margin
        return Point(p.x.coerceIn(m, maxOf(m, width - m)), p.y.coerceIn(m, maxOf(m, height - m)))
    }
}
