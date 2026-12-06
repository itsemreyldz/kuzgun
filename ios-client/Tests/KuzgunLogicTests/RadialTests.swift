import XCTest
@testable import KuzgunLogic

final class RadialTests: XCTestCase {
    func testFirstItemAtTwelveThenClockwise() {
        let p = Radial.positions(count: 4, radius: 100)
        XCTAssertEqual(p[0].x, 0, accuracy: 0.001); XCTAssertEqual(p[0].y, -100, accuracy: 0.001)
        XCTAssertEqual(p[1].x, 100, accuracy: 0.001); XCTAssertEqual(p[1].y, 0, accuracy: 0.001)
        XCTAssertEqual(p[2].x, 0, accuracy: 0.001); XCTAssertEqual(p[2].y, 100, accuracy: 0.001)
        XCTAssertEqual(p[3].x, -100, accuracy: 0.001); XCTAssertEqual(p[3].y, 0, accuracy: 0.001)
    }

    func testPickAndDeadZone() {
        XCTAssertEqual(Radial.pick(dx: 3, dy: 3, count: 4, deadZone: 20), -1)
        XCTAssertEqual(Radial.pick(dx: 0, dy: -80, count: 4, deadZone: 20), 0)
        XCTAssertEqual(Radial.pick(dx: 80, dy: 0, count: 4, deadZone: 20), 1)
        XCTAssertEqual(Radial.pick(dx: 0, dy: 80, count: 4, deadZone: 20), 2)
        XCTAssertEqual(Radial.pick(dx: -80, dy: 0, count: 4, deadZone: 20), 3)
        XCTAssertEqual(Radial.pick(dx: 80, dy: 0, count: 0, deadZone: 20), -1)
    }

    func testClampKeepsRingOnScreen() {
        let c = Radial.clamp(.init(x: 5, y: 5), radius: 100, margin: 10, width: 400, height: 800)
        XCTAssertEqual(c, .init(x: 110, y: 110))
        let d = Radial.clamp(.init(x: 399, y: 799), radius: 100, margin: 10, width: 400, height: 800)
        XCTAssertEqual(d, .init(x: 290, y: 690))
    }

    func testClampOnTinyScreen() {
        XCTAssertEqual(Radial.clamp(.init(x: 50, y: 50), radius: 100, margin: 10, width: 80, height: 80), .init(x: 110, y: 110))
    }
}
