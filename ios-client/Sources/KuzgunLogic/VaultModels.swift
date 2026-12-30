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

    public init(schemaVersion: Int = 14, settings: Settings = Settings(), theme: Theme = Theme(),
                bookmarks: [Bookmark] = [], filterSerial: UInt64 = 0, hardwareSeed: UInt32 = 0) {
        self.schemaVersion = schemaVersion; self.settings = settings; self.theme = theme
        self.bookmarks = bookmarks; self.filterSerial = filterSerial; self.hardwareSeed = hardwareSeed
    }

    // Forward compatible: unknown keys are ignored, absent sections fall back to defaults.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = try c.decodeIfPresent(Int.self, forKey: .schemaVersion) ?? 14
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
    public var launcher: Bool
    public var betaChannel: Bool
    public var updateDownload: Bool
    public var updateMetered: Bool
    public var keyboardMode: Bool
    public var singleKeys: [String: String]
    public var shortcuts: [String: String]
    public var highContrast: Bool
    public var dpiOptimize: Bool
    public var extensionsEnabled: Bool
    public var showStatusBar: Bool
    public var stripTracking: Bool
    public var lookalikeWarning: Bool
    public var captureGuard: Bool
    public var verticalTabs: Bool
    public var groupTabs: Bool
    public var autoDuck: Bool
    public var publicWifiShield: Bool
    public var linkHints: Bool
    public var mouseGestures: Bool
    public var linkPreview: Bool
    public var linkPreviewHover: Bool
    public var formRecovery: Bool
    public var videoMemory: Bool
    public var zoomMemory: Bool
    public var clipboardGuard: Bool
    public var dictionary: Bool
    public var warmFilter: Int
    public var webrtcGuard: Bool
    public var autoDark: Bool
    public var changeHighlight: Bool
    public var sunsetAt: String
    public var parcelCard: Bool
    public var restoreSession: Bool
    public var homeHidden: [String]
    public var homeOrder: [String]
    public var homeWide: [String]
    public var snowYard: SnowYard?
    public var savedLooks: [SavedLook] = []
    public var savedLayouts: [SavedLayout] = []
    public var downloadLimitKbps: Int
    public var clipboardLinks: Bool
    public var recall: Bool
    public var compactBar: Bool
    public var bookmarksBar: Bool
    /// "session", "5m", "15m", "30m", "1h" or "on_close" (desktop lock choices; mirrored).
    public var autoLock: String
    public var clipboardClearSecs: Int
    public var workspaces: [String: WorkspacePrefs]
    public var ring: [String]
    public var toolbar: [String]
    public var tabWidth: Int
    public var railWidth: Int
    public var panelWidth: Int
    public var peekAltClick: Bool
    public var miniLinks: Bool
    public var siteRules: [SiteRule]
    public var duplicateHint: Bool
    public var askManyTabs: Bool
    public var dailyRates: Bool
    public var autoPip: Bool
    public var tabIslands: Bool
    public var neverSleep: [String]
    public var batterySaver: Bool
    public var heavyAlert: Bool

    enum CodingKeys: String, CodingKey {
        case autoUpdate = "auto_update", shieldEnabled = "shield_enabled"
        case blockThirdPartyCookies = "block_third_party_cookies"
        case fingerprintGuard = "fingerprint_guard", ghostDecoy = "ghost_decoy"
        case saveHistory = "save_history", memorySaver = "memory_saver"
        case sleepAfterMinutes = "sleep_after_minutes", preconnect
        case searchCockpit = "search_cockpit", cookieBanners = "cookie_banners"
        case youtubeCleaner = "youtube_cleaner", gameModeAuto = "game_mode_auto", launcher, betaChannel = "beta_channel", updateDownload = "update_download", updateMetered = "update_metered", keyboardMode = "keyboard_mode", singleKeys = "single_keys", shortcuts, highContrast = "high_contrast", dpiOptimize = "dpi_optimize"
        case extensionsEnabled = "extensions_enabled"
        case showStatusBar = "show_status_bar", stripTracking = "strip_tracking"
        case lookalikeWarning = "lookalike_warning", captureGuard = "capture_guard"
        case verticalTabs = "vertical_tabs", groupTabs = "group_tabs", autoDuck = "auto_duck"
        case publicWifiShield = "public_wifi_shield"
        case linkHints = "link_hints"
        case mouseGestures = "mouse_gestures"
        case linkPreview = "link_preview"
        case linkPreviewHover = "link_preview_hover"
        case formRecovery = "form_recovery"
        case videoMemory = "video_memory"
        case zoomMemory = "zoom_memory"
        case clipboardGuard = "clipboard_guard"
        case dictionary = "dictionary"
        case warmFilter = "warm_filter"
        case webrtcGuard = "webrtc_guard"
        case autoDark = "auto_dark"
        case changeHighlight = "change_highlight"
        case sunsetAt = "sunset_at"
        case parcelCard = "parcel_card"
        case restoreSession = "restore_session", homeHidden = "home_hidden"
        case homeOrder = "home_order", homeWide = "home_wide", snowYard = "snow_yard", savedLooks = "saved_looks", savedLayouts = "saved_layouts"
        case downloadLimitKbps = "download_limit_kbps", clipboardLinks = "clipboard_links", recall
        case compactBar = "compact_bar", bookmarksBar = "bookmarks_bar", autoLock = "auto_lock"
        case clipboardClearSecs = "clipboard_clear_secs", workspaces
        case ring
        case toolbar
        case tabWidth = "tab_width"
        case railWidth = "rail_width"
        case panelWidth = "panel_width"
        case peekAltClick = "peek_alt_click"
        case miniLinks = "mini_links"
        case siteRules = "site_rules"
        case duplicateHint = "duplicate_hint"
        case askManyTabs = "ask_many_tabs"
        case dailyRates = "daily_rates"
        case autoPip = "auto_pip"
        case tabIslands = "tab_islands"
        case neverSleep = "never_sleep"
        case batterySaver = "battery_saver"
        case heavyAlert = "heavy_alert"
    }

    public init(autoUpdate: Bool = true, shieldEnabled: Bool = true, blockThirdPartyCookies: Bool = true,
                fingerprintGuard: Bool = true, ghostDecoy: DecoyKind = .news, saveHistory: Bool = true,
                memorySaver: Bool = true, sleepAfterMinutes: Int = 15, preconnect: Bool = true,
                searchCockpit: Bool = true, cookieBanners: Bool = true, youtubeCleaner: Bool = true,
                gameModeAuto: Bool = true, launcher: Bool = false, betaChannel: Bool = false, updateDownload: Bool = true, updateMetered: Bool = false, keyboardMode: Bool = false, singleKeys: [String: String] = [:], shortcuts: [String: String] = [:], highContrast: Bool = false, dpiOptimize: Bool = false, extensionsEnabled: Bool = false,
                showStatusBar: Bool = false, stripTracking: Bool = true, lookalikeWarning: Bool = true,
                captureGuard: Bool = true, verticalTabs: Bool = false, groupTabs: Bool = false, autoDuck: Bool = true,
                publicWifiShield: Bool = true,
                linkHints: Bool = true,
                mouseGestures: Bool = true,
                linkPreview: Bool = true,
                linkPreviewHover: Bool = false,
                formRecovery: Bool = true,
                videoMemory: Bool = true,
                zoomMemory: Bool = true,
                clipboardGuard: Bool = true,
                dictionary: Bool = false,
                warmFilter: Int = 0,
                webrtcGuard: Bool = true,
                autoDark: Bool = false,
                changeHighlight: Bool = true,
                sunsetAt: String = "",
                parcelCard: Bool = false,
                restoreSession: Bool = false,
                homeHidden: [String] = [], homeOrder: [String] = [], homeWide: [String] = [], snowYard: SnowYard? = nil,
                downloadLimitKbps: Int = 0,
                clipboardLinks: Bool = true, recall: Bool = false,
                compactBar: Bool = true, bookmarksBar: Bool = false, autoLock: String = "on_close",
                clipboardClearSecs: Int = 0, workspaces: [String: WorkspacePrefs] = [:],
                ring: [String] = ["private", "summarize", "xray", "ghost"],
                toolbar: [String] = ["lock"],
                tabWidth: Int = 208,
                railWidth: Int = 224,
                panelWidth: Int = 400,
                peekAltClick: Bool = true,
                miniLinks: Bool = false,
                siteRules: [SiteRule] = [],
                duplicateHint: Bool = true,
                askManyTabs: Bool = false,
                dailyRates: Bool = false,
                autoPip: Bool = false,
                tabIslands: Bool = false,
                neverSleep: [String] = [],
                batterySaver: Bool = true,
                heavyAlert: Bool = false) {
        self.autoUpdate = autoUpdate; self.shieldEnabled = shieldEnabled
        self.blockThirdPartyCookies = blockThirdPartyCookies
        self.fingerprintGuard = fingerprintGuard; self.ghostDecoy = ghostDecoy
        self.saveHistory = saveHistory; self.memorySaver = memorySaver
        self.sleepAfterMinutes = sleepAfterMinutes; self.preconnect = preconnect
        self.searchCockpit = searchCockpit; self.cookieBanners = cookieBanners
        self.youtubeCleaner = youtubeCleaner; self.gameModeAuto = gameModeAuto; self.launcher = launcher; self.betaChannel = betaChannel; self.updateDownload = updateDownload; self.updateMetered = updateMetered; self.keyboardMode = keyboardMode; self.singleKeys = singleKeys; self.shortcuts = shortcuts; self.highContrast = highContrast; self.dpiOptimize = dpiOptimize
        self.extensionsEnabled = extensionsEnabled
        self.showStatusBar = showStatusBar; self.stripTracking = stripTracking
        self.lookalikeWarning = lookalikeWarning; self.captureGuard = captureGuard
        self.verticalTabs = verticalTabs; self.groupTabs = groupTabs; self.autoDuck = autoDuck
        self.publicWifiShield = publicWifiShield
        self.linkHints = linkHints
        self.mouseGestures = mouseGestures
        self.linkPreview = linkPreview
        self.linkPreviewHover = linkPreviewHover
        self.formRecovery = formRecovery
        self.videoMemory = videoMemory
        self.zoomMemory = zoomMemory
        self.clipboardGuard = clipboardGuard
        self.dictionary = dictionary
        self.warmFilter = warmFilter
        self.webrtcGuard = webrtcGuard
        self.autoDark = autoDark
        self.changeHighlight = changeHighlight
        self.sunsetAt = sunsetAt
        self.parcelCard = parcelCard
        self.restoreSession = restoreSession; self.homeHidden = homeHidden
        self.homeOrder = homeOrder; self.homeWide = homeWide; self.snowYard = snowYard
        self.downloadLimitKbps = downloadLimitKbps; self.clipboardLinks = clipboardLinks
        self.recall = recall
        self.compactBar = compactBar; self.bookmarksBar = bookmarksBar; self.autoLock = autoLock
        self.clipboardClearSecs = clipboardClearSecs; self.workspaces = workspaces
        self.ring = ring
        self.toolbar = toolbar
        self.tabWidth = tabWidth
        self.railWidth = railWidth
        self.panelWidth = panelWidth
        self.peekAltClick = peekAltClick
        self.miniLinks = miniLinks
        self.siteRules = siteRules
        self.duplicateHint = duplicateHint
        self.askManyTabs = askManyTabs
        self.dailyRates = dailyRates
        self.autoPip = autoPip
        self.tabIslands = tabIslands
        self.neverSleep = neverSleep
        self.batterySaver = batterySaver
        self.heavyAlert = heavyAlert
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
        launcher = try c.decodeIfPresent(Bool.self, forKey: .launcher) ?? false
        betaChannel = try c.decodeIfPresent(Bool.self, forKey: .betaChannel) ?? false
        updateDownload = try c.decodeIfPresent(Bool.self, forKey: .updateDownload) ?? true
        updateMetered = try c.decodeIfPresent(Bool.self, forKey: .updateMetered) ?? false
        keyboardMode = try c.decodeIfPresent(Bool.self, forKey: .keyboardMode) ?? false
        singleKeys = try c.decodeIfPresent([String: String].self, forKey: .singleKeys) ?? [:]
        shortcuts = try c.decodeIfPresent([String: String].self, forKey: .shortcuts) ?? [:]
        highContrast = try c.decodeIfPresent(Bool.self, forKey: .highContrast) ?? false
        dpiOptimize = try c.decodeIfPresent(Bool.self, forKey: .dpiOptimize) ?? false
        extensionsEnabled = try c.decodeIfPresent(Bool.self, forKey: .extensionsEnabled) ?? false
        showStatusBar = try c.decodeIfPresent(Bool.self, forKey: .showStatusBar) ?? false
        stripTracking = try c.decodeIfPresent(Bool.self, forKey: .stripTracking) ?? true
        lookalikeWarning = try c.decodeIfPresent(Bool.self, forKey: .lookalikeWarning) ?? true
        captureGuard = try c.decodeIfPresent(Bool.self, forKey: .captureGuard) ?? true
        verticalTabs = try c.decodeIfPresent(Bool.self, forKey: .verticalTabs) ?? false
        groupTabs = try c.decodeIfPresent(Bool.self, forKey: .groupTabs) ?? false
        autoDuck = try c.decodeIfPresent(Bool.self, forKey: .autoDuck) ?? true
        publicWifiShield = try c.decodeIfPresent(Bool.self, forKey: .publicWifiShield) ?? true
        linkHints = try c.decodeIfPresent(Bool.self, forKey: .linkHints) ?? true
        mouseGestures = try c.decodeIfPresent(Bool.self, forKey: .mouseGestures) ?? true
        linkPreview = try c.decodeIfPresent(Bool.self, forKey: .linkPreview) ?? true
        linkPreviewHover = try c.decodeIfPresent(Bool.self, forKey: .linkPreviewHover) ?? false
        formRecovery = try c.decodeIfPresent(Bool.self, forKey: .formRecovery) ?? true
        videoMemory = try c.decodeIfPresent(Bool.self, forKey: .videoMemory) ?? true
        zoomMemory = try c.decodeIfPresent(Bool.self, forKey: .zoomMemory) ?? true
        clipboardGuard = try c.decodeIfPresent(Bool.self, forKey: .clipboardGuard) ?? true
        dictionary = try c.decodeIfPresent(Bool.self, forKey: .dictionary) ?? false
        warmFilter = try c.decodeIfPresent(Int.self, forKey: .warmFilter) ?? 0
        webrtcGuard = try c.decodeIfPresent(Bool.self, forKey: .webrtcGuard) ?? true
        autoDark = try c.decodeIfPresent(Bool.self, forKey: .autoDark) ?? false
        changeHighlight = try c.decodeIfPresent(Bool.self, forKey: .changeHighlight) ?? true
        sunsetAt = try c.decodeIfPresent(String.self, forKey: .sunsetAt) ?? ""
        parcelCard = try c.decodeIfPresent(Bool.self, forKey: .parcelCard) ?? false
        restoreSession = try c.decodeIfPresent(Bool.self, forKey: .restoreSession) ?? false
        homeHidden = try c.decodeIfPresent([String].self, forKey: .homeHidden) ?? []
        homeOrder = try c.decodeIfPresent([String].self, forKey: .homeOrder) ?? []
        homeWide = try c.decodeIfPresent([String].self, forKey: .homeWide) ?? []
        snowYard = try c.decodeIfPresent(SnowYard.self, forKey: .snowYard)
        savedLooks = try c.decodeIfPresent([SavedLook].self, forKey: .savedLooks) ?? []
        savedLayouts = try c.decodeIfPresent([SavedLayout].self, forKey: .savedLayouts) ?? []
        downloadLimitKbps = try c.decodeIfPresent(Int.self, forKey: .downloadLimitKbps) ?? 0
        clipboardLinks = try c.decodeIfPresent(Bool.self, forKey: .clipboardLinks) ?? true
        recall = try c.decodeIfPresent(Bool.self, forKey: .recall) ?? false
        compactBar = try c.decodeIfPresent(Bool.self, forKey: .compactBar) ?? true
        bookmarksBar = try c.decodeIfPresent(Bool.self, forKey: .bookmarksBar) ?? false
        autoLock = try c.decodeIfPresent(String.self, forKey: .autoLock) ?? "on_close"
        clipboardClearSecs = try c.decodeIfPresent(Int.self, forKey: .clipboardClearSecs) ?? 0
        workspaces = try c.decodeIfPresent([String: WorkspacePrefs].self, forKey: .workspaces) ?? [:]
        ring = try c.decodeIfPresent([String].self, forKey: .ring) ?? ["private", "summarize", "xray", "ghost"]
        toolbar = try c.decodeIfPresent([String].self, forKey: .toolbar) ?? ["lock"]
        tabWidth = try c.decodeIfPresent(Int.self, forKey: .tabWidth) ?? 208
        railWidth = try c.decodeIfPresent(Int.self, forKey: .railWidth) ?? 224
        panelWidth = try c.decodeIfPresent(Int.self, forKey: .panelWidth) ?? 400
        peekAltClick = try c.decodeIfPresent(Bool.self, forKey: .peekAltClick) ?? true
        miniLinks = try c.decodeIfPresent(Bool.self, forKey: .miniLinks) ?? false
        siteRules = try c.decodeIfPresent([SiteRule].self, forKey: .siteRules) ?? []
        duplicateHint = try c.decodeIfPresent(Bool.self, forKey: .duplicateHint) ?? true
        askManyTabs = try c.decodeIfPresent(Bool.self, forKey: .askManyTabs) ?? false
        dailyRates = try c.decodeIfPresent(Bool.self, forKey: .dailyRates) ?? false
        autoPip = try c.decodeIfPresent(Bool.self, forKey: .autoPip) ?? false
        tabIslands = try c.decodeIfPresent(Bool.self, forKey: .tabIslands) ?? false
        neverSleep = try c.decodeIfPresent([String].self, forKey: .neverSleep) ?? []
        batterySaver = try c.decodeIfPresent(Bool.self, forKey: .batterySaver) ?? true
        heavyAlert = try c.decodeIfPresent(Bool.self, forKey: .heavyAlert) ?? false
    }
}

/// Choices of one desktop workspace; mirrored so that saving settings here does not drop them.
public struct WorkspacePrefs: Codable, Equatable {
    public var bookmarksBar: Bool?
    public var accent: String?
    public var isolated: Bool
    public var preset: String?
    public var lightPreset: String?
    public var wallpaper: String?

    enum CodingKeys: String, CodingKey { case bookmarksBar = "bookmarks_bar", accent, isolated, preset, lightPreset = "light_preset", wallpaper }

    public init(bookmarksBar: Bool? = nil, accent: String? = nil, isolated: Bool = false,
                preset: String? = nil, lightPreset: String? = nil, wallpaper: String? = nil) {
        self.bookmarksBar = bookmarksBar; self.accent = accent; self.isolated = isolated
        self.preset = preset; self.lightPreset = lightPreset; self.wallpaper = wallpaper
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        bookmarksBar = try c.decodeIfPresent(Bool.self, forKey: .bookmarksBar)
        accent = try c.decodeIfPresent(String.self, forKey: .accent)
        isolated = try c.decodeIfPresent(Bool.self, forKey: .isolated) ?? false
        preset = try c.decodeIfPresent(String.self, forKey: .preset)
        lightPreset = try c.decodeIfPresent(String.self, forKey: .lightPreset)
        wallpaper = try c.decodeIfPresent(String.self, forKey: .wallpaper)
    }
}

/// Where the desktop opens a site (mirrored).
public struct SiteRule: Codable, Equatable {
    public var host: String
    public var subdomains: Bool
    public var space: String
    public var container: String
    public var exempt: Bool

    public init(host: String, subdomains: Bool = false, space: String = "", container: String = "", exempt: Bool = false) {
        self.host = host; self.subdomains = subdomains; self.space = space
        self.container = container; self.exempt = exempt
    }
}

/// The picture behind the desktop's new tab page (mirrored).
public struct Wallpaper: Codable, Equatable {
    public var id = ""
    public var x = 50
    public var y = 50
    public var scale = 100
    public var brightness = 100
    public var dim = 0
    public var saturation = 100
    public var blur = 0
    public var hue: Int? = nil
    public var light = 50

    public init(id: String = "") { self.id = id }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
        x = try c.decodeIfPresent(Int.self, forKey: .x) ?? 50
        y = try c.decodeIfPresent(Int.self, forKey: .y) ?? 50
        scale = try c.decodeIfPresent(Int.self, forKey: .scale) ?? 100
        brightness = try c.decodeIfPresent(Int.self, forKey: .brightness) ?? 100
        dim = try c.decodeIfPresent(Int.self, forKey: .dim) ?? 0
        saturation = try c.decodeIfPresent(Int.self, forKey: .saturation) ?? 100
        blur = try c.decodeIfPresent(Int.self, forKey: .blur) ?? 0
        hue = try c.decodeIfPresent(Int.self, forKey: .hue)
        light = try c.decodeIfPresent(Int.self, forKey: .light) ?? 50
    }
}

/// What moves behind the desktop's new tab page (mirrored).
public struct Atmosphere: Codable, Equatable {
    public var id = ""
    public var density = 50
    public var speed = 50
    public var wind = 10
    public var touch = true
    public var play = false
    public var pile = 50
    public var melt = 35
    public var grain = 50
    public var quality = "auto"

    public init() {}

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? ""
        density = try c.decodeIfPresent(Int.self, forKey: .density) ?? 50
        speed = try c.decodeIfPresent(Int.self, forKey: .speed) ?? 50
        wind = try c.decodeIfPresent(Int.self, forKey: .wind) ?? 10
        touch = try c.decodeIfPresent(Bool.self, forKey: .touch) ?? true
        play = try c.decodeIfPresent(Bool.self, forKey: .play) ?? false
        pile = try c.decodeIfPresent(Int.self, forKey: .pile) ?? 50
        melt = try c.decodeIfPresent(Int.self, forKey: .melt) ?? 35
        grain = try c.decodeIfPresent(Int.self, forKey: .grain) ?? 50
        quality = try c.decodeIfPresent(String.self, forKey: .quality) ?? "auto"
    }
}

/// How the desktop's interface moves (mirrored).
public struct Moves: Codable, Equatable {
    public var profile = "system"
    public var speed = 100
    public var distance = 100
    public var spring = 0
    public var light = 100
    public var tabs = true
    public var panels = true
    public var trace = true
    public var veil = 100

    public init() {}

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        profile = try c.decodeIfPresent(String.self, forKey: .profile) ?? "system"
        speed = try c.decodeIfPresent(Int.self, forKey: .speed) ?? 100
        distance = try c.decodeIfPresent(Int.self, forKey: .distance) ?? 100
        spring = try c.decodeIfPresent(Int.self, forKey: .spring) ?? 0
        light = try c.decodeIfPresent(Int.self, forKey: .light) ?? 100
        tabs = try c.decodeIfPresent(Bool.self, forKey: .tabs) ?? true
        panels = try c.decodeIfPresent(Bool.self, forKey: .panels) ?? true
        trace = try c.decodeIfPresent(Bool.self, forKey: .trace) ?? true
        veil = try c.decodeIfPresent(Int.self, forKey: .veil) ?? 100
    }
}

/// A look the user kept under a name on the desktop (mirrored).
public struct SavedLook: Codable, Equatable {
    public var name: String
    public var theme: Theme
}

/// An arrangement of the desktop window kept under a name (mirrored).
public struct SavedLayout: Codable, Equatable {
    public var name: String
    public var showStatusBar, compactBar, bookmarksBar, verticalTabs, groupTabs: Bool
    public var density: String
    public var toolbar: [String]
    public var tabWidth, railWidth, panelWidth: Int

    enum CodingKeys: String, CodingKey {
        case name, density, toolbar
        case showStatusBar = "show_status_bar", compactBar = "compact_bar", bookmarksBar = "bookmarks_bar"
        case verticalTabs = "vertical_tabs", groupTabs = "group_tabs"
        case tabWidth = "tab_width", railWidth = "rail_width", panelWidth = "panel_width"
    }
}

/// What was built in the snow of a new tab on the desktop; mirrored for the same reason.
public struct SnowYard: Codable, Equatable {
    public var v = 1
    public var statues: [SnowStatue] = []
}

public struct SnowStatue: Codable, Equatable {
    public var x: Int
    public var y: Int
    public var balls: [Int]
    public var extras: [String]
    public var scarf: String
}

public struct Theme: Codable, Equatable {
    /// Desktop surface palette; mirrored so that saving the theme here does not reset it.
    public var preset: String
    /// "light", "obsidian" or "system" (desktop; mirrored).
    public var mode: String
    public var accent: String
    public var ghostAccent: String
    public var glassOpacity: Double
    public var glassBlur: Int
    public var siteTint: Bool
    // The rest is the desktop's; mirrored for the same reason.
    public var lightPreset: String = "porcelain"
    public var accentAuto: Bool = true
    public var tone: String = "site"
    public var motion: String = "balanced"
    public var moves: Moves = Moves()
    public var density: String = "balanced"
    public var corners: String = "soft"
    public var textSize: Int = 100
    public var wallpaper: Wallpaper = Wallpaper(id: "lykia")
    public var atmosphere: Atmosphere = Atmosphere()

    enum CodingKeys: String, CodingKey {
        case preset, mode, accent, ghostAccent = "ghost_accent", glassOpacity = "glass_opacity"
        case glassBlur = "glass_blur", siteTint = "site_tint"
        case lightPreset = "light_preset", accentAuto = "accent_auto", tone, motion, moves, density, corners
        case textSize = "text_size", wallpaper, atmosphere
    }

    public init(preset: String = "midnight", mode: String = "system", accent: String = "#394BA8", ghostAccent: String = "#E11D48",
                glassOpacity: Double = 0.92, glassBlur: Int = 24, siteTint: Bool = true) {
        self.preset = preset; self.mode = mode; self.accent = accent; self.ghostAccent = ghostAccent
        self.glassOpacity = glassOpacity; self.glassBlur = glassBlur; self.siteTint = siteTint
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        preset = try c.decodeIfPresent(String.self, forKey: .preset) ?? "midnight"
        accent = try c.decodeIfPresent(String.self, forKey: .accent) ?? "#394BA8"
        ghostAccent = try c.decodeIfPresent(String.self, forKey: .ghostAccent) ?? "#E11D48"
        glassOpacity = try c.decodeIfPresent(Double.self, forKey: .glassOpacity) ?? 0.92
        mode = try c.decodeIfPresent(String.self, forKey: .mode) ?? "system"
        glassBlur = try c.decodeIfPresent(Int.self, forKey: .glassBlur) ?? 24
        siteTint = try c.decodeIfPresent(Bool.self, forKey: .siteTint) ?? true
        lightPreset = try c.decodeIfPresent(String.self, forKey: .lightPreset) ?? "porcelain"
        accentAuto = try c.decodeIfPresent(Bool.self, forKey: .accentAuto) ?? true
        tone = try c.decodeIfPresent(String.self, forKey: .tone) ?? "site"
        motion = try c.decodeIfPresent(String.self, forKey: .motion) ?? "balanced"
        moves = try c.decodeIfPresent(Moves.self, forKey: .moves) ?? Moves()
        density = try c.decodeIfPresent(String.self, forKey: .density) ?? "balanced"
        corners = try c.decodeIfPresent(String.self, forKey: .corners) ?? "soft"
        textSize = try c.decodeIfPresent(Int.self, forKey: .textSize) ?? 100
        wallpaper = try c.decodeIfPresent(Wallpaper.self, forKey: .wallpaper) ?? Wallpaper(id: "lykia")
        atmosphere = try c.decodeIfPresent(Atmosphere.self, forKey: .atmosphere) ?? Atmosphere()
    }

    /// The phone is always dark: "the theme's own accent" is the dark default's (midnight), not the deeper one drawn for light pages.
    public static let darkAccent = "#BFCBFF"
    public var shownAccent: String { accentAuto ? Theme.darkAccent : accent }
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
