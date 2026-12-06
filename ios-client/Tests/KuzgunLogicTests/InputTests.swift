import XCTest
@testable import KuzgunLogic

final class InputTests: XCTestCase {
    func testBlankIsRejected() {
        XCTAssertNil(Input.normalize(""))
        XCTAssertNil(Input.normalize("   "))
    }

    func testBareDomainGetsHTTPS() {
        XCTAssertEqual(Input.normalize("example.com"), "https://example.com")
        XCTAssertEqual(Input.normalize("sub.example.org/path?q=1"), "https://sub.example.org/path?q=1")
    }

    func testExplicitHTTPIsKept() {
        XCTAssertEqual(Input.normalize("http://example.com/a"), "http://example.com/a")
        XCTAssertEqual(Input.normalize("  https://example.com  "), "https://example.com")
    }

    func testLocalhostAndIPUseHTTP() {
        XCTAssertEqual(Input.normalize("localhost:8080"), "http://localhost:8080")
        XCTAssertEqual(Input.normalize("192.168.1.1"), "http://192.168.1.1")
    }

    func testPlainTextBecomesASearch() {
        XCTAssertEqual(Input.normalize("kuzgun tarayici"), "https://duckduckgo.com/?q=kuzgun%20tarayici")
        XCTAssertEqual(Input.normalize("hello"), "https://duckduckgo.com/?q=hello")
    }

    func testDangerousSchemesNeverNavigate() {
        for raw in ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "intent://x#Intent;end", "content://x"] {
            let out = Input.normalize(raw)
            XCTAssertNotNil(out, raw)
            XCTAssertTrue(out?.hasPrefix(Input.searchURL) ?? false, raw)
        }
    }

    func testHostPortWithoutSchemeIsNotAScheme() {
        XCTAssertEqual(Input.normalize("example.com:8443/x"), "https://example.com:8443/x")
    }

    func testHostAndTitle() {
        XCTAssertEqual(Input.host("https://example.com/a"), "example.com")
        XCTAssertEqual(Input.title(for: "https://www.example.com/a"), "example.com")
        XCTAssertEqual(Input.title(for: "not a url"), "not a url")
    }

    func testPasswordRules() {
        XCTAssertNotNil(Input.passwordProblem("short"))
        XCTAssertNotNil(Input.passwordProblem("password1234"))
        XCTAssertNotNil(Input.passwordProblem("aaaaaaaaaaaa"))
        XCTAssertNil(Input.passwordProblem("mavi-kuzgun-gece-yarisi"))
        XCTAssertNil(Input.passwordProblem("kuzgun-kuzgun-kuzgun-kuzgun"))
    }

    func testPasswordLengthCountsCodePoints() {
        XCTAssertNotNil(Input.passwordProblem("😀😁😂🤣😃😄😅😆😉")) // 9 code points
    }
}
