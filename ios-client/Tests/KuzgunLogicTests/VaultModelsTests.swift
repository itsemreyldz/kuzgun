import XCTest
@testable import KuzgunLogic

final class VaultModelsTests: XCTestCase {
    // Shape produced by core-vault's `VaultData` (snake_case keys).
    private let sample = """
    {
      "schema_version": 2,
      "settings": { "auto_update": true, "shield_enabled": true, "block_third_party_cookies": false,
                    "fingerprint_guard": true, "ghost_decoy": "weather" },
      "theme": { "accent": "#4CC9FF", "ghost_accent": "#FF2A5F", "glass_opacity": 0.8 },
      "bookmarks": [ { "id": "0123456789abcdef", "title": "Örnek", "url": "https://example.com", "created_ms": 1700000000000 } ],
      "filter_serial": 42,
      "a_field_from_a_newer_core": { "x": 1 }
    }
    """

    func testParsesCoreJSONAndIgnoresUnknownKeys() throws {
        let v = try VaultJSON.parse(sample)
        XCTAssertEqual(v.schemaVersion, 2)
        XCTAssertEqual(v.settings.ghostDecoy, .weather)
        XCTAssertFalse(v.settings.blockThirdPartyCookies)
        XCTAssertEqual(v.theme.accent, "#4CC9FF")
        XCTAssertEqual(v.theme.glassOpacity, 0.8, accuracy: 0.0001)
        XCTAssertEqual(v.bookmarks.first?.title, "Örnek")
        XCTAssertEqual(v.bookmarks.first?.createdMs, 1_700_000_000_000)
        XCTAssertEqual(v.filterSerial, 42)
    }

    func testMissingSectionsFallBackToDefaults() throws {
        let v = try VaultJSON.parse(#"{"schema_version":2}"#)
        XCTAssertTrue(v.settings.autoUpdate)      // auto-update is on by default
        XCTAssertTrue(v.settings.shieldEnabled)
        XCTAssertEqual(v.theme.accent, "#345FE5")
        XCTAssertEqual(v.theme.shownAccent, Theme.darkAccent)
        XCTAssertTrue(v.bookmarks.isEmpty)
    }

    func testEncodesWithTheKeysTheCoreExpects() throws {
        let s = try VaultJSON.encode(Settings(autoUpdate: false, ghostDecoy: .weather))
        XCTAssertTrue(s.contains("\"auto_update\":false"), s)
        XCTAssertTrue(s.contains("\"ghost_decoy\":\"weather\""), s)
        let t = try VaultJSON.encode(Theme(glassOpacity: 0.5))
        XCTAssertTrue(t.contains("\"ghost_accent\":\"#E11D48\""), t)
        XCTAssertTrue(t.contains("\"glass_opacity\":0.5"), t)
    }

    func testSavingSettingsKeepsTheDesktopOnlyChoices() throws {
        let v = try VaultJSON.parse(#"{"schema_version":5,"settings":{"dpi_optimize":true,"search_cockpit":false,"extensions_enabled":true},"hardware_seed":4000000000}"#)
        XCTAssertEqual(v.hardwareSeed, 4_000_000_000)
        let s = try VaultJSON.encode(v.settings)
        XCTAssertTrue(s.contains("\"dpi_optimize\":true"), s)
        XCTAssertTrue(s.contains("\"search_cockpit\":false"), s)
        XCTAssertTrue(s.contains("\"game_mode_auto\":true"), s)
        XCTAssertTrue(s.contains("\"extensions_enabled\":true"), s)
    }

    func testTelemetryMatchesTheWebImplementation() {
        XCTAssertEqual(Telemetry.nodeId("abc"), "20331")
        XCTAssertEqual(Telemetry.nodeId("kuzgun"), "08373")
    }

    func testHexColor() {
        let c = parseHexColor("#00FFB4")
        XCTAssertEqual(c?.r ?? -1, 0, accuracy: 0.001)
        XCTAssertEqual(c?.g ?? -1, 1, accuracy: 0.001)
        XCTAssertNil(parseHexColor("00FFB4"))
        XCTAssertNil(parseHexColor("#GGGGGG"))
        XCTAssertNil(parseHexColor("#FFF"))
    }

    func testErrorTextFallsBack() {
        XCTAssertEqual(ErrorText.text(code: "wrong_password", fallback: "x"), "Parola yanlış veya kasa değiştirilmiş.")
        XCTAssertEqual(ErrorText.text(code: "internal", fallback: "ham mesaj"), "ham mesaj")
    }
}
