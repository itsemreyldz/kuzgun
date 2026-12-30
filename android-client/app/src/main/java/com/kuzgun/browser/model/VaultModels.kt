package com.kuzgun.browser.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** JSON mirror of core-vault's `VaultData` (see core-vault/src/migrator.rs). */
@Serializable
data class VaultData(
    @SerialName("schema_version") val schemaVersion: Int = 14,
    val settings: Settings = Settings(),
    val theme: Theme = Theme(),
    val bookmarks: List<Bookmark> = emptyList(),
    @SerialName("filter_serial") val filterSerial: Long = 0,
    @SerialName("hardware_seed") val hardwareSeed: Long = 0,
)

@Serializable
data class Settings(
    @SerialName("auto_update") val autoUpdate: Boolean = true,
    @SerialName("shield_enabled") val shieldEnabled: Boolean = true,
    @SerialName("block_third_party_cookies") val blockThirdPartyCookies: Boolean = true,
    @SerialName("fingerprint_guard") val fingerprintGuard: Boolean = true,
    @SerialName("ghost_decoy") val ghostDecoy: DecoyKind = DecoyKind.News,
    @SerialName("save_history") val saveHistory: Boolean = true,
    @SerialName("memory_saver") val memorySaver: Boolean = true,
    @SerialName("sleep_after_minutes") val sleepAfterMinutes: Int = 15,
    val preconnect: Boolean = true,
    // Desktop features. Mirrored so that saving settings here does not reset them.
    @SerialName("search_cockpit") val searchCockpit: Boolean = true,
    @SerialName("cookie_banners") val cookieBanners: Boolean = true,
    @SerialName("youtube_cleaner") val youtubeCleaner: Boolean = true,
    @SerialName("game_mode_auto") val gameModeAuto: Boolean = true,
    val launcher: Boolean = false,
    @SerialName("beta_channel") val betaChannel: Boolean = false,
    @SerialName("keyboard_mode") val keyboardMode: Boolean = false,
    @SerialName("single_keys") val singleKeys: Map<String, String> = emptyMap(),
    val shortcuts: Map<String, String> = emptyMap(),
    @SerialName("high_contrast") val highContrast: Boolean = false,
    @SerialName("dpi_optimize") val dpiOptimize: Boolean = false,
    @SerialName("extensions_enabled") val extensionsEnabled: Boolean = false,
    @SerialName("show_status_bar") val showStatusBar: Boolean = false,
    @SerialName("strip_tracking") val stripTracking: Boolean = true,
    @SerialName("lookalike_warning") val lookalikeWarning: Boolean = true,
    @SerialName("capture_guard") val captureGuard: Boolean = true,
    @SerialName("vertical_tabs") val verticalTabs: Boolean = false,
    @SerialName("group_tabs") val groupTabs: Boolean = false,
    @SerialName("auto_duck") val autoDuck: Boolean = true,
    @SerialName("public_wifi_shield") val publicWifiShield: Boolean = true,
    @SerialName("link_hints") val linkHints: Boolean = true,
    @SerialName("mouse_gestures") val mouseGestures: Boolean = true,
    @SerialName("link_preview") val linkPreview: Boolean = true,
    @SerialName("link_preview_hover") val linkPreviewHover: Boolean = false,
    @SerialName("form_recovery") val formRecovery: Boolean = true,
    @SerialName("video_memory") val videoMemory: Boolean = true,
    @SerialName("zoom_memory") val zoomMemory: Boolean = true,
    @SerialName("clipboard_guard") val clipboardGuard: Boolean = true,
    @SerialName("dictionary") val dictionary: Boolean = false,
    @SerialName("warm_filter") val warmFilter: Int = 0,
    @SerialName("webrtc_guard") val webrtcGuard: Boolean = true,
    @SerialName("auto_dark") val autoDark: Boolean = false,
    @SerialName("change_highlight") val changeHighlight: Boolean = true,
    @SerialName("sunset_at") val sunsetAt: String = "",
    @SerialName("parcel_card") val parcelCard: Boolean = false,
    @SerialName("restore_session") val restoreSession: Boolean = false,
    @SerialName("home_hidden") val homeHidden: List<String> = emptyList(),
    @SerialName("home_order") val homeOrder: List<String> = emptyList(),
    @SerialName("home_wide") val homeWide: List<String> = emptyList(),
    @SerialName("snow_yard") val snowYard: SnowYard? = null,
    @SerialName("saved_looks") val savedLooks: List<SavedLook> = emptyList(),
    @SerialName("saved_layouts") val savedLayouts: List<SavedLayout> = emptyList(),
    @SerialName("download_limit_kbps") val downloadLimitKbps: Int = 0,
    @SerialName("clipboard_links") val clipboardLinks: Boolean = true,
    @SerialName("recall") val recall: Boolean = false,
    @SerialName("compact_bar") val compactBar: Boolean = true,
    @SerialName("bookmarks_bar") val bookmarksBar: Boolean = false,
    /** "session", "5m", "15m", "30m", "1h" or "on_close" (desktop lock choices; mirrored). */
    @SerialName("auto_lock") val autoLock: String = "on_close",
    @SerialName("clipboard_clear_secs") val clipboardClearSecs: Int = 0,
    val workspaces: Map<String, WorkspacePrefs> = emptyMap(),
    val ring: List<String> = listOf("private", "summarize", "xray", "ghost"),
    val toolbar: List<String> = listOf("lock"),
    @SerialName("tab_width") val tabWidth: Int = 208,
    @SerialName("rail_width") val railWidth: Int = 224,
    @SerialName("panel_width") val panelWidth: Int = 400,
    @SerialName("peek_alt_click") val peekAltClick: Boolean = true,
    @SerialName("mini_links") val miniLinks: Boolean = false,
    @SerialName("site_rules") val siteRules: List<SiteRule> = emptyList(),
    @SerialName("duplicate_hint") val duplicateHint: Boolean = true,
    @SerialName("ask_many_tabs") val askManyTabs: Boolean = false,
    @SerialName("daily_rates") val dailyRates: Boolean = false,
    @SerialName("auto_pip") val autoPip: Boolean = false,
    @SerialName("tab_islands") val tabIslands: Boolean = false,
    @SerialName("never_sleep") val neverSleep: List<String> = emptyList(),
    @SerialName("battery_saver") val batterySaver: Boolean = true,
    @SerialName("heavy_alert") val heavyAlert: Boolean = false,
    @SerialName("update_download") val updateDownload: Boolean = true,
    @SerialName("update_metered") val updateMetered: Boolean = false,
)

@Serializable
data class WorkspacePrefs(
    @SerialName("bookmarks_bar") val bookmarksBar: Boolean? = null,
    val accent: String? = null,
    val isolated: Boolean = false,
    val preset: String? = null,
    @SerialName("light_preset") val lightPreset: String? = null,
    val wallpaper: String? = null,
)

/** Where the desktop opens a site (mirrored). */
@Serializable
data class SiteRule(
    val host: String = "",
    val subdomains: Boolean = false,
    val space: String = "",
    val container: String = "",
    val exempt: Boolean = false,
)

@Serializable
enum class DecoyKind {
    @SerialName("news") News,
    @SerialName("weather") Weather,
}

/** The picture behind the desktop's new tab page (mirrored). */
@Serializable
data class Wallpaper(
    val id: String = "",
    val x: Int = 50,
    val y: Int = 50,
    val scale: Int = 100,
    val brightness: Int = 100,
    val dim: Int = 0,
    val saturation: Int = 100,
    val blur: Int = 0,
    val hue: Int? = null,
    val light: Int = 50,
)

/** What moves behind the desktop's new tab page (mirrored). */
@Serializable
data class Atmosphere(
    val id: String = "",
    val density: Int = 50,
    val speed: Int = 50,
    val wind: Int = 10,
    val touch: Boolean = true,
    val play: Boolean = false,
    val pile: Int = 50,
    val melt: Int = 35,
    val grain: Int = 50,
    val quality: String = "auto",
)

/** How the desktop's interface moves (mirrored). */
@Serializable
data class Moves(
    val profile: String = "system",
    val speed: Int = 100,
    val distance: Int = 100,
    val spring: Int = 0,
    val light: Int = 100,
    val tabs: Boolean = true,
    val panels: Boolean = true,
    val trace: Boolean = true,
    val veil: Int = 100,
)

/** A look the user kept under a name on the desktop (mirrored). */
@Serializable
data class SavedLook(val name: String, val theme: Theme)

/** An arrangement of the desktop window kept under a name (mirrored). */
@Serializable
data class SavedLayout(
    val name: String,
    @SerialName("show_status_bar") val showStatusBar: Boolean,
    @SerialName("compact_bar") val compactBar: Boolean,
    @SerialName("bookmarks_bar") val bookmarksBar: Boolean,
    @SerialName("vertical_tabs") val verticalTabs: Boolean,
    @SerialName("group_tabs") val groupTabs: Boolean,
    val density: String,
    val toolbar: List<String>,
    @SerialName("tab_width") val tabWidth: Int,
    @SerialName("rail_width") val railWidth: Int,
    @SerialName("panel_width") val panelWidth: Int,
)

/** What was built in the snow of a new tab on the desktop; mirrored for the same reason. */
@Serializable
data class SnowYard(val v: Int = 1, val statues: List<SnowStatue> = emptyList())

@Serializable
data class SnowStatue(
    val x: Int = 500,
    val y: Int = 500,
    val balls: List<Int> = emptyList(),
    val extras: List<String> = emptyList(),
    val scarf: String = "iris",
)

@Serializable
data class Theme(
    /** Desktop surface palette; mirrored so that saving the theme here does not reset it. */
    val preset: String = "midnight",
    @SerialName("light_preset") val lightPreset: String = "porcelain",
    /** "light", "obsidian" or "system" (desktop; mirrored). */
    val mode: String = "system",
    @SerialName("accent_auto") val accentAuto: Boolean = true,
    val accent: String = "#394BA8",
    @SerialName("ghost_accent") val ghostAccent: String = "#E11D48",
    @SerialName("glass_opacity") val glassOpacity: Float = 0.92f,
    @SerialName("glass_blur") val glassBlur: Int = 24,
    @SerialName("site_tint") val siteTint: Boolean = true,
    val tone: String = "site",
    val motion: String = "balanced",
    val moves: Moves = Moves(),
    val density: String = "balanced",
    val corners: String = "soft",
    @SerialName("text_size") val textSize: Int = 100,
    val wallpaper: Wallpaper = Wallpaper(id = "lykia"),
    val atmosphere: Atmosphere = Atmosphere(),
) {
    /** The phone is always dark: "the theme's own accent" is the dark default's, not the deeper one drawn for light pages. */
    val shownAccent: String get() = if (accentAuto) DARK_ACCENT else accent

    companion object {
        /** Midnight's accent (`shared-ui/src/lib/themes.ts`). */
        const val DARK_ACCENT = "#BFCBFF"
    }
}

@Serializable
data class Bookmark(
    val id: String,
    val title: String,
    val url: String,
    @SerialName("created_ms") val createdMs: Long = 0,
    val folder: String = "",
)

object VaultJson {
    /** Forward compatible: newer cores may add fields. */
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    fun parse(text: String): VaultData = json.decodeFromString(VaultData.serializer(), text)
    fun encode(settings: Settings): String = json.encodeToString(Settings.serializer(), settings)
    fun encode(theme: Theme): String = json.encodeToString(Theme.serializer(), theme)
}

/** One browser tab. Private tabs live in a Gecko private-mode session. */
data class Tab(
    val id: String,
    val url: String = "",
    val title: String = "Yeni Sekme",
    val isPrivate: Boolean = false,
    val canGoBack: Boolean = false,
    val loading: Boolean = false,
)
