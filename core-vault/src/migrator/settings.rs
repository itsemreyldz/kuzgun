//! The choices the user makes: switches and colours. Part of the vault schema.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum DecoyKind {
    #[default]
    News,
    Weather,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub auto_update: bool,
    pub shield_enabled: bool,
    pub block_third_party_cookies: bool,
    pub fingerprint_guard: bool,
    pub ghost_decoy: DecoyKind,
    /// Record visited pages (encrypted, vault only).
    pub save_history: bool,
    /// Discard the web view of long-idle background tabs.
    pub memory_saver: bool,
    /// Idle minutes before a background tab is put to sleep.
    pub sleep_after_minutes: u32,
    /// Resolve a typed host before the user presses Enter.
    pub preconnect: bool,
    /// Search with Google and dress the results as KUZGUN Search (off: DuckDuckGo).
    pub search_cockpit: bool,
    /// Reject or hide cookie banners.
    pub cookie_banners: bool,
    /// Hide and skip YouTube ads.
    pub youtube_cleaner: bool,
    /// Turn game mode on by itself while a full-screen game runs.
    pub game_mode_auto: bool,
    /// Alt+Space opens the quick launcher from anywhere (off: it is the Windows window menu).
    pub launcher: bool,
    /// Offer pre-release versions too.
    pub beta_channel: bool,
    /// Single keys act outside text fields (`crate::keymap`).
    pub keyboard_mode: bool,
    /// Action → key, where the user changed the default.
    pub single_keys: std::collections::BTreeMap<String, String>,
    /// Shortcut → combination such as "ctrl+shift+e", where changed.
    pub shortcuts: std::collections::BTreeMap<String, String>,
    pub high_contrast: bool,
    /// Route page traffic through the local DoH + TLS-fragmentation proxy.
    pub dpi_optimize: bool,
    /// Load the extensions the user installed (takes effect after a restart).
    pub extensions_enabled: bool,
    /// Show the status bar under the page.
    pub show_status_bar: bool,
    /// Drop campaign and click identifiers from addresses before they load.
    pub strip_tracking: bool,
    /// Warn before opening an address that imitates a well-known site.
    pub lookalike_warning: bool,
    /// Hold back unencrypted pages on Wi-Fi without a password.
    pub public_wifi_shield: bool,
    /// Keep the window out of screen recordings while secrets are on screen.
    pub capture_guard: bool,
    /// Show tabs in a rail on the left instead of the top strip.
    pub vertical_tabs: bool,
    /// Collect tabs of the same site into collapsible groups.
    pub group_tabs: bool,
    /// Turn other tabs down while a new one starts playing.
    pub auto_duck: bool,
    /// Press "f" to follow links with the keyboard.
    pub link_hints: bool,
    /// Drag with the right button for back, forward and close.
    pub mouse_gestures: bool,
    /// Show what a link leads to while Alt is held over it.
    pub link_preview: bool,
    /// …and also after resting on it, without Alt.
    pub link_preview_hover: bool,
    /// Keep half-written form text in memory so it can be put back.
    pub form_recovery: bool,
    /// Remember the playback speed chosen on a site.
    pub video_memory: bool,
    /// Undo software that swaps a copied payment address.
    pub clipboard_guard: bool,
    /// Explain a double-clicked word with the local model.
    pub dictionary: bool,
    /// Warm light over pages, in percent (0 = off).
    pub warm_filter: u8,
    /// Do not let video calls reveal the addresses of the local network.
    pub webrtc_guard: bool,
    /// Open every page in the engine's dark mode.
    pub auto_dark: bool,
    /// Mark what was added to a page since the last visit.
    pub change_highlight: bool,
    /// "HH:MM" when the evening look begins; empty = no digital sunset.
    pub sunset_at: String,
    /// Look for a parcel number on the clipboard while the start page is open.
    pub parcel_card: bool,
    /// Reopen the last session's tabs by itself instead of offering them.
    pub restore_session: bool,
    /// New-tab page modules the user has put away.
    pub home_hidden: Vec<String>,
    /// Speed limit for downloads in KiB per second; 0 means none.
    pub download_limit_kbps: u32,
    /// Offer to open a web address found on the clipboard when the window gets the focus.
    pub clipboard_links: bool,
    /// Keep the text of pages read, to find them again by what they said.
    pub recall: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            auto_update: true,
            shield_enabled: true,
            block_third_party_cookies: true,
            fingerprint_guard: true,
            ghost_decoy: DecoyKind::News,
            save_history: true,
            memory_saver: true,
            sleep_after_minutes: 15,
            preconnect: true,
            search_cockpit: true,
            cookie_banners: true,
            youtube_cleaner: true,
            game_mode_auto: true,
            launcher: false,
            beta_channel: false,
            keyboard_mode: false,
            single_keys: Default::default(),
            shortcuts: Default::default(),
            high_contrast: false,
            dpi_optimize: false,
            extensions_enabled: false,
            show_status_bar: true,
            strip_tracking: true,
            lookalike_warning: true,
            public_wifi_shield: true,
            capture_guard: true,
            vertical_tabs: false,
            group_tabs: false,
            auto_duck: true,
            link_hints: true,
            mouse_gestures: true,
            link_preview: true,
            link_preview_hover: false,
            form_recovery: true,
            video_memory: true,
            clipboard_guard: true,
            dictionary: false,
            warm_filter: 0,
            webrtc_guard: true,
            auto_dark: false,
            change_highlight: true,
            sunset_at: String::new(),
            parcel_card: false,
            restore_session: false,
            home_hidden: Vec::new(),
            download_limit_kbps: 0,
            clipboard_links: true,
            recall: false,
        }
    }
}

/// The surface palette; the accent colours are chosen on top of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ThemePreset {
    /// "Kuzgun Gece".
    #[default]
    Onyx,
    /// "Buzlu Kristal".
    Frost,
    /// "Zümrüt Gölge".
    Emerald,
    /// "Saf OLED Siyah".
    Oled,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Theme {
    pub preset: ThemePreset,
    /// Primary accent (cold emerald by default).
    pub accent: String,
    /// Alert colour for panic / destructive actions.
    pub ghost_accent: String,
    pub glass_opacity: f32,
}

impl Default for Theme {
    fn default() -> Self {
        Self {
            preset: ThemePreset::Onyx,
            accent: "#10B981".into(),
            ghost_accent: "#E11D48".into(),
            glass_opacity: 0.92,
        }
    }
}
