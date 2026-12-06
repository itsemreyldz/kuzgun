import Foundation

/// Geometry of the radial command ring (mirrors shared-ui/src/lib/radial.ts).
public enum Radial {
    public struct Point: Equatable {
        public var x: Double
        public var y: Double
        public init(x: Double, y: Double) { self.x = x; self.y = y }
    }

    /// Item centres on a circle, first at 12 o'clock, clockwise.
    public static func positions(count: Int, radius: Double) -> [Point] {
        (0..<max(count, 0)).map { i in
            let a = -Double.pi / 2 + 2 * Double.pi * Double(i) / Double(count)
            return Point(x: cos(a) * radius, y: sin(a) * radius)
        }
    }

    /// Segment under an offset from the centre, or -1 inside the dead zone.
    public static func pick(dx: Double, dy: Double, count: Int, deadZone: Double) -> Int {
        if count <= 0 || hypot(dx, dy) < deadZone { return -1 }
        var a = atan2(dy, dx) + Double.pi / 2
        a = (a.truncatingRemainder(dividingBy: 2 * Double.pi) + 2 * Double.pi).truncatingRemainder(dividingBy: 2 * Double.pi)
        let seg = 2 * Double.pi / Double(count)
        return Int(((a + seg / 2) / seg).rounded(.down)) % count
    }

    /// Keep the whole ring on screen.
    public static func clamp(_ p: Point, radius: Double, margin: Double, width: Double, height: Double) -> Point {
        let m = radius + margin
        return Point(x: min(max(p.x, m), max(m, width - m)), y: min(max(p.y, m), max(m, height - m)))
    }
}
