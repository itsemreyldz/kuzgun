import Foundation

/// JSON mirror of core-vault's `VaultData` (see core-vault/src/migrator.rs).
public struct VaultData: Codable, Equatable {
    public var schemaVersion: Int
    public var settings: Settings
    public var theme: Theme
    public var bookmarks: [Bookmark]
    public var filterSerial: UInt64
    public var hardwareSeed: UInt32

    enum CodingKeys: String, CodingKey {
        case schemaVersion = "schema_version", settings, theme, bookmarks, filterSerial = "filter_serial"
        case hardwareSeed = "hardware_seed"
    }

    public init(schemaVersion: Int = 6, settings: Settings = Settings(), theme: Theme = Theme(),
                bookmarks: [Bookmark] = [], filterSerial: UInt64 = 0, hardwareSeed: UInt32 = 0) {
        self.schemaVersion = schemaVersion; self.settings = settings; self.theme = theme
        self.bookmarks = bookmarks; self.filterSerial = filterSerial; self.hardwareSeed = hardwareSeed
    }

    // Forward compatible: unknown keys are ignored, absent sections fall back to defaults.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = try c.decodeIfPresent(Int.self, forKey: .schemaVersion) ?? 6
        settings = try c.decodeIfPresent(Settings.self, forKey: .settings) ?? Settings()
        theme = try c.decodeIfPresent(Theme.self, forKey: .theme) ?? Theme()
        bookmarks = try c.decodeIfPresent([Bookmark].self, forKey: .bookmarks) ?? []
        filterSerial = try c.decodeIfPresent(UInt64.self, forKey: .filterSerial) ?? 0
        hardwareSeed = try c.decodeIfPresent(UInt32.self, forKey: .hardwareSeed) ?? 0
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
    public var saveHistory: Bool
    public var memorySaver: Bool
    public var sleepAfterMinutes: Int
    public var preconnect: Bool
    // Desktop features. Mirrored so that saving settings here does not reset them.
    public var searchCockpit: Bool
    public var cookieBanners: Bool
    public var youtubeCleaner: Bool
    public var gameModeAuto: Bool
    public var dpiOptimize: Bool
    public var extensionsEnabled: Bool
    public var showStatusBar: Bool
    public var stripTracking: Bool
    public var lookalikeWarning: Bool
    public var captureGuard: Bool
    public var verticalTabs: Bool
    public var groupTabs: Bool
    public var autoDuck: Bool

    enum CodingKeys: String, CodingKey {
        case autoUpdate = "auto_update", shieldEnabled = "shield_enabled"
        case blockThirdPartyCookies = "block_third_party_cookies"
        case fingerprintGuard = "fingerprint_guard", ghostDecoy = "ghost_decoy"
        case saveHistory = "save_history", memorySaver = "memory_saver"
        case sleepAfterMinutes = "sleep_after_minutes", preconnect
        case searchCockpit = "search_cockpit", cookieBanners = "cookie_banners"
        case youtubeCleaner = "youtube_cleaner", gameModeAuto = "game_mode_auto", dpiOptimize = "dpi_optimize"
        case extensionsEnabled = "extensions_enabled"
        case showStatusBar = "show_status_bar", stripTracking = "strip_tracking"
        case lookalikeWarning = "lookalike_warning", captureGuard = "capture_guard"
        case verticalTabs = "vertical_tabs", groupTabs = "group_tabs", autoDuck = "auto_duck"
    }

    public init(autoUpdate: Bool = true, shieldEnabled: Bool = true, blockThirdPartyCookies: Bool = true,
                fingerprintGuard: Bool = true, ghostDecoy: DecoyKind = .news, saveHistory: Bool = true,
                memorySaver: Bool = true, sleepAfterMinutes: Int = 15, preconnect: Bool = true,
                searchCockpit: Bool = true, cookieBanners: Bool = true, youtubeCleaner: Bool = true,
                gameModeAuto: Bool = true, dpiOptimize: Bool = false, extensionsEnabled: Bool = false,
                showStatusBar: Bool = true, stripTracking: Bool = true, lookalikeWarning: Bool = true,
                captureGuard: Bool = true, verticalTabs: Bool = false, groupTabs: Bool = false, autoDuck: Bool = true) {
        self.autoUpdate = autoUpdate; self.shieldEnabled = shieldEnabled
        self.blockThirdPartyCookies = blockThirdPartyCookies
        self.fingerprintGuard = fingerprintGuard; self.ghostDecoy = ghostDecoy
        self.saveHistory = saveHistory; self.memorySaver = memorySaver
        self.sleepAfterMinutes = sleepAfterMinutes; self.preconnect = preconnect
        self.searchCockpit = searchCockpit; self.cookieBanners = cookieBanners
        self.youtubeCleaner = youtubeCleaner; self.gameModeAuto = gameModeAuto; self.dpiOptimize = dpiOptimize
        self.extensionsEnabled = extensionsEnabled
        self.showStatusBar = showStatusBar; self.stripTracking = stripTracking
        self.lookalikeWarning = lookalikeWarning; self.captureGuard = captureGuard
        self.verticalTabs = verticalTabs; self.groupTabs = groupTabs; self.autoDuck = autoDuck
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        autoUpdate = try c.decodeIfPresent(Bool.self, forKey: .autoUpdate) ?? true
        shieldEnabled = try c.decodeIfPresent(Bool.self, forKey: .shieldEnabled) ?? true
        blockThirdPartyCookies = try c.decodeIfPresent(Bool.self, forKey: .blockThirdPartyCookies) ?? true
        fingerprintGuard = try c.decodeIfPresent(Bool.self, forKey: .fingerprintGuard) ?? true
        ghostDecoy = try c.decodeIfPresent(DecoyKind.self, forKey: .ghostDecoy) ?? .news
        saveHistory = try c.decodeIfPresent(Bool.self, forKey: .saveHistory) ?? true
        memorySaver = try c.decodeIfPresent(Bool.self, forKey: .memorySaver) ?? true
        sleepAfterMinutes = try c.decodeIfPresent(Int.self, forKey: .sleepAfterMinutes) ?? 15
        preconnect = try c.decodeIfPresent(Bool.self, forKey: .preconnect) ?? true
        searchCockpit = try c.decodeIfPresent(Bool.self, forKey: .searchCockpit) ?? true
        cookieBanners = try c.decodeIfPresent(Bool.self, forKey: .cookieBanners) ?? true
        youtubeCleaner = try c.decodeIfPresent(Bool.self, forKey: .youtubeCleaner) ?? true
        gameModeAuto = try c.decodeIfPresent(Bool.self, forKey: .gameModeAuto) ?? true
        dpiOptimize = try c.decodeIfPresent(Bool.self, forKey: .dpiOptimize) ?? false
        extensionsEnabled = try c.decodeIfPresent(Bool.self, forKey: .extensionsEnabled) ?? false
        showStatusBar = try c.decodeIfPresent(Bool.self, forKey: .showStatusBar) ?? true
        stripTracking = try c.decodeIfPresent(Bool.self, forKey: .stripTracking) ?? true
        lookalikeWarning = try c.decodeIfPresent(Bool.self, forKey: .lookalikeWarning) ?? true
        captureGuard = try c.decodeIfPresent(Bool.self, forKey: .captureGuard) ?? true
        verticalTabs = try c.decodeIfPresent(Bool.self, forKey: .verticalTabs) ?? false
        groupTabs = try c.decodeIfPresent(Bool.self, forKey: .groupTabs) ?? false
        autoDuck = try c.decodeIfPresent(Bool.self, forKey: .autoDuck) ?? true
    }
}

public struct Theme: Codable, Equatable {
    /// Desktop surface palette; mirrored so that saving the theme here does not reset it.
    public var preset: String
    public var accent: String
    public var ghostAccent: String
    public var glassOpacity: Double

    enum CodingKeys: String, CodingKey {
        case preset, accent, ghostAccent = "ghost_accent", glassOpacity = "glass_opacity"
    }

    public init(preset: String = "onyx", accent: String = "#10B981", ghostAccent: String = "#E11D48", glassOpacity: Double = 0.92) {
        self.preset = preset; self.accent = accent; self.ghostAccent = ghostAccent; self.glassOpacity = glassOpacity
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        preset = try c.decodeIfPresent(String.self, forKey: .preset) ?? "onyx"
        accent = try c.decodeIfPresent(String.self, forKey: .accent) ?? "#10B981"
        ghostAccent = try c.decodeIfPresent(String.self, forKey: .ghostAccent) ?? "#E11D48"
        glassOpacity = try c.decodeIfPresent(Double.self, forKey: .glassOpacity) ?? 0.92
    }
}

public struct Bookmark: Codable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var url: String
    public var createdMs: UInt64
    public var folder: String

    enum CodingKeys: String, CodingKey { case id, title, url, createdMs = "created_ms", folder }

    public init(id: String, title: String, url: String, createdMs: UInt64 = 0, folder: String = "") {
        self.id = id; self.title = title; self.url = url; self.createdMs = createdMs; self.folder = folder
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        url = try c.decode(String.self, forKey: .url)
        createdMs = try c.decodeIfPresent(UInt64.self, forKey: .createdMs) ?? 0
        folder = try c.decodeIfPresent(String.self, forKey: .folder) ?? ""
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
