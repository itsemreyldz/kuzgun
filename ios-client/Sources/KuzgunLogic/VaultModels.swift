import Foundation

/// JSON mirror of core-vault's `VaultData` (see core-vault/src/migrator.rs).
public struct VaultData: Codable, Equatable {
    public var schemaVersion: Int
    public var settings: Settings
    public var theme: Theme
    public var bookmarks: [Bookmark]
    public var filterSerial: UInt64

    enum CodingKeys: String, CodingKey {
        case schemaVersion = "schema_version", settings, theme, bookmarks, filterSerial = "filter_serial"
    }

    public init(schemaVersion: Int = 2, settings: Settings = Settings(), theme: Theme = Theme(),
                bookmarks: [Bookmark] = [], filterSerial: UInt64 = 0) {
        self.schemaVersion = schemaVersion; self.settings = settings; self.theme = theme
        self.bookmarks = bookmarks; self.filterSerial = filterSerial
    }

    // Forward compatible: unknown keys are ignored, absent sections fall back to defaults.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = try c.decodeIfPresent(Int.self, forKey: .schemaVersion) ?? 2
        settings = try c.decodeIfPresent(Settings.self, forKey: .settings) ?? Settings()
        theme = try c.decodeIfPresent(Theme.self, forKey: .theme) ?? Theme()
        bookmarks = try c.decodeIfPresent([Bookmark].self, forKey: .bookmarks) ?? []
        filterSerial = try c.decodeIfPresent(UInt64.self, forKey: .filterSerial) ?? 0
    }
}

public enum DecoyKind: String, Codable, Equatable {
    case news, weather
}

public struct Settings: Codable, Equatable {
    public var autoUpdate: Bool
    public var shieldEnabled: Bool
    public var blockThirdPartyCookies: Bool
    public var fingerprintGuard: Bool
    public var ghostDecoy: DecoyKind

    enum CodingKeys: String, CodingKey {
        case autoUpdate = "auto_update", shieldEnabled = "shield_enabled"
        case blockThirdPartyCookies = "block_third_party_cookies"
        case fingerprintGuard = "fingerprint_guard", ghostDecoy = "ghost_decoy"
    }

    public init(autoUpdate: Bool = true, shieldEnabled: Bool = true, blockThirdPartyCookies: Bool = true,
                fingerprintGuard: Bool = true, ghostDecoy: DecoyKind = .news) {
        self.autoUpdate = autoUpdate; self.shieldEnabled = shieldEnabled
        self.blockThirdPartyCookies = blockThirdPartyCookies
        self.fingerprintGuard = fingerprintGuard; self.ghostDecoy = ghostDecoy
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        autoUpdate = try c.decodeIfPresent(Bool.self, forKey: .autoUpdate) ?? true
        shieldEnabled = try c.decodeIfPresent(Bool.self, forKey: .shieldEnabled) ?? true
        blockThirdPartyCookies = try c.decodeIfPresent(Bool.self, forKey: .blockThirdPartyCookies) ?? true
        fingerprintGuard = try c.decodeIfPresent(Bool.self, forKey: .fingerprintGuard) ?? true
        ghostDecoy = try c.decodeIfPresent(DecoyKind.self, forKey: .ghostDecoy) ?? .news
    }
}

public struct Theme: Codable, Equatable {
    public var accent: String
    public var ghostAccent: String
    public var glassOpacity: Double

    enum CodingKeys: String, CodingKey {
        case accent, ghostAccent = "ghost_accent", glassOpacity = "glass_opacity"
    }

    public init(accent: String = "#00FFB4", ghostAccent: String = "#FF2A5F", glassOpacity: Double = 0.72) {
        self.accent = accent; self.ghostAccent = ghostAccent; self.glassOpacity = glassOpacity
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        accent = try c.decodeIfPresent(String.self, forKey: .accent) ?? "#00FFB4"
        ghostAccent = try c.decodeIfPresent(String.self, forKey: .ghostAccent) ?? "#FF2A5F"
        glassOpacity = try c.decodeIfPresent(Double.self, forKey: .glassOpacity) ?? 0.72
    }
}

public struct Bookmark: Codable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var url: String
    public var createdMs: UInt64

    enum CodingKeys: String, CodingKey { case id, title, url, createdMs = "created_ms" }

    public init(id: String, title: String, url: String, createdMs: UInt64 = 0) {
        self.id = id; self.title = title; self.url = url; self.createdMs = createdMs
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        url = try c.decode(String.self, forKey: .url)
        createdMs = try c.decodeIfPresent(UInt64.self, forKey: .createdMs) ?? 0
    }
}

public enum VaultJSON {
    public static func parse(_ text: String) throws -> VaultData {
        try JSONDecoder().decode(VaultData.self, from: Data(text.utf8))
    }

    public static func encode<T: Encodable>(_ value: T) throws -> String {
        let enc = JSONEncoder()
        enc.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return String(decoding: try enc.encode(value), as: UTF8.self)
    }
}

/// Parse `#RRGGBB`; nil for anything else.
public func parseHexColor(_ hex: String) -> (r: Double, g: Double, b: Double)? {
    guard hex.count == 7, hex.hasPrefix("#"), let v = UInt32(hex.dropFirst(), radix: 16) else { return nil }
    return (Double((v >> 16) & 0xFF) / 255, Double((v >> 8) & 0xFF) / 255, Double(v & 0xFF) / 255)
}
