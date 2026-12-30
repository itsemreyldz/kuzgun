//! The choices the user makes: switches and colours. Part of the vault schema.

use super::{is_hex_color, theme::ThemePreset};
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum DecoyKind {
    #[default]
    News,
    Weather,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub auto_update: bool,
    /// Fetch a found update in the background; it is still installed only when the user says so.
    pub update_download: bool,
    /// Also fetch it over a connection that is paid by the amount.
    pub update_metered: bool,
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
    /// Hide YouTube's ad boxes and mute its video ads.
    pub youtube_cleaner: bool,
    /// Turn game mode on by itself while a full-screen game runs.
    pub game_mode_auto: bool,
    /// The quick launcher opens from anywhere with `keymap::launcher_keys` (off: no key is taken).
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
    /// Remember how large the user made the pages of a site.
    pub zoom_memory: bool,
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
    /// Order of the new tab's modules; those not named follow in their own order.
    pub home_order: Vec<String>,
    /// Modules that take the whole width.
    pub home_wide: Vec<String>,
    /// What was built in the snow, only when the user asked to keep it.
    pub snow_yard: Option<super::SnowYard>,
    /// Looks kept by name, from the Theme Studio.
    pub saved_looks: Vec<super::SavedLook>,
    /// Arrangements of the window kept by name.
    pub saved_layouts: Vec<super::SavedLayout>,
    /// Speed limit for downloads in KiB per second; 0 means none.
    pub download_limit_kbps: u32,
    /// Offer to open a web address found on the clipboard when the window gets the focus.
    pub clipboard_links: bool,
    /// Keep the text of pages read, to find them again by what they said.
    pub recall: bool,
    /// One thin row for the address bar instead of two.
    pub compact_bar: bool,
    /// Show the bookmarks bar under the address bar.
    pub bookmarks_bar: bool,
    /// When the vault locks by itself.
    pub auto_lock: AutoLock,
    /// Seconds after which a copied secret leaves the clipboard; 0 = it stays.
    pub clipboard_clear_secs: u32,
    /// What a workspace changes: its own bookmarks bar, accent and cookie jar. Key = workspace id.
    pub workspaces: std::collections::BTreeMap<String, WorkspacePrefs>,
    /// What the command ring offers, clockwise from the top (`ActionId` in the interface).
    pub ring: Vec<String>,
    /// The buttons at the end of the toolbar, in order.
    pub toolbar: Vec<String>,
    /// Widest a tab gets, in px.
    pub tab_width: u16,
    /// Width of the tab rail, in px.
    pub rail_width: u16,
    /// Width of the side panels, in px.
    pub panel_width: u16,
    /// Alt and a click open a link as a preview above the page.
    pub peek_alt_click: bool,
    /// Links from other programs open in a small window of their own.
    pub mini_links: bool,
    /// Sites that always open in one work space or account container.
    pub site_rules: Vec<SiteRule>,
    /// Offer the tab that already shows an address that is being opened.
    pub duplicate_hint: bool,
    /// Ask before the window closes with many tabs open.
    pub ask_many_tabs: bool,
    /// Get the central bank's daily rates for a currency typed in the address field.
    pub daily_rates: bool,
    /// Keep a playing video in a small window when its tab is left.
    pub auto_pip: bool,
    /// Offer to group the tabs that were opened from one another.
    pub tab_islands: bool,
    /// Sites whose tabs are never put to sleep.
    pub never_sleep: Vec<String>,
    /// Put background tabs to sleep sooner while on battery.
    pub battery_saver: bool,
    /// Say when the page in front keeps the processor busy.
    pub heavy_alert: bool,
}

/// Where the pages of a site open. The most exact rule wins; a rule never moves a private tab.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SiteRule {
    pub host: String,
    /// Also the addresses in front of the host (`mail.` of `example.com`).
    pub subdomains: bool,
    /// Work space, or empty for whichever is open.
    pub space: String,
    /// Account container, or empty for the work space's own profile.
    pub container: String,
    /// The host is left out of a wider rule instead.
    pub exempt: bool,
}

/// When the vault locks without being asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum AutoLock {
    /// Opens without the password, also after a restart, until the user locks it by hand
    /// or picks a time again (the key is kept protected by the operating system).
    #[serde(rename = "session")]
    Session,
    #[serde(rename = "5m")]
    Minutes5,
    #[serde(rename = "15m")]
    Minutes15,
    #[serde(rename = "30m")]
    Minutes30,
    #[serde(rename = "1h")]
    Hour1,
    /// Locked whenever the app closes, never by idling (what 2.0.0 did).
    #[default]
    #[serde(rename = "on_close")]
    OnClose,
}

impl AutoLock {
    /// Idle time after which the vault locks; `None` when it does not lock by idling.
    pub fn idle_ms(self) -> Option<u64> {
        match self {
            AutoLock::Minutes5 => Some(5 * 60_000),
            AutoLock::Minutes15 => Some(15 * 60_000),
            AutoLock::Minutes30 => Some(30 * 60_000),
            AutoLock::Hour1 => Some(60 * 60_000),
            AutoLock::Session | AutoLock::OnClose => None,
        }
    }
}

/// Choices of one workspace; whatever is unset follows the global setting.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct WorkspacePrefs {
    pub bookmarks_bar: Option<bool>,
    /// `#RRGGBB`
    pub accent: Option<String>,
    /// Its tabs keep their cookies and storage apart from every other workspace.
    pub isolated: bool,
    /// Looks and picture of its own; `None` follows the general ones.
    pub preset: Option<ThemePreset>,
    pub light_preset: Option<ThemePreset>,
    /// A built-in picture, or empty for none.
    pub wallpaper: Option<String>,
}

/// What the clipboard-clear choices offer, in seconds.
pub const CLIPBOARD_CLEAR_CHOICES: [u32; 5] = [0, 30, 300, 3600, 7200];

/// Names of interface actions, each once. Which names exist is the interface's business.
pub(super) fn action_ids(ids: Vec<String>, least: usize, most: usize) -> Result<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for id in ids {
        if id.is_empty() || id.len() > 32 || !id.bytes().all(|b| b.is_ascii_lowercase() || b == b'_') {
            return Err(Error::InvalidInput("unknown action"));
        }
        if !out.contains(&id) {
            out.push(id);
        }
    }
    if !(least..=most).contains(&out.len()) {
        return Err(Error::InvalidInput("too few or too many actions"));
    }
    Ok(out)
}

impl Settings {
    /// Reject what the screen cannot have produced.
    pub fn validated(mut self) -> Result<Settings> {
        if !CLIPBOARD_CLEAR_CHOICES.contains(&self.clipboard_clear_secs) {
            return Err(Error::InvalidInput("clipboard wait is not one of the offered choices"));
        }
        if self.workspaces.len() > 32 {
            return Err(Error::InvalidInput("too many workspaces"));
        }
        self.site_rules = crate::site_rules::validated(self.site_rules)?;
        self.ring = action_ids(self.ring, 3, 8)?;
        self.toolbar = action_ids(self.toolbar, 0, 8)?;
        self.tab_width = self.tab_width.clamp(120, 320);
        self.rail_width = self.rail_width.clamp(160, 400);
        self.panel_width = self.panel_width.clamp(320, 640);
        self.snow_yard = self.snow_yard.map(super::SnowYard::validated).transpose()?;
        self.saved_looks = super::moves::looks(self.saved_looks)?;
        self.saved_layouts = super::moves::layouts(self.saved_layouts)?;
        self.never_sleep = self.never_sleep.iter().filter_map(|h| crate::sites::host_key(&format!("http://{h}/"))).take(200).collect();
        for (id, prefs) in &mut self.workspaces {
            prefs.preset = prefs.preset.filter(|p| p.fits_dark());
            prefs.light_preset = prefs.light_preset.filter(|p| p.fits_light());
            if prefs.wallpaper.as_deref().is_some_and(|w| !super::theme::wallpaper_id_ok(w)) {
                return Err(Error::InvalidInput("unknown wallpaper"));
            }
            if id.is_empty() || id.len() > 64 {
                return Err(Error::InvalidInput("workspace id must be 1-64 characters"));
            }
            if prefs.accent.as_deref().is_some_and(|c| !is_hex_color(c)) {
                return Err(Error::InvalidInput("colors must be #RRGGBB"));
            }
        }
        Ok(self)
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            auto_update: true,
            update_download: true,
            update_metered: false,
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
            show_status_bar: false,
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
            zoom_memory: true,
            clipboard_guard: true,
            dictionary: false,
            warm_filter: 0,
            webrtc_guard: true,
            auto_dark: false,
            change_highlight: true,
            sunset_at: String::new(),
            parcel_card: false,
            restore_session: false,
            // A new tab begins with the search and the favourites; the rest is one click away.
            home_hidden: ["actions", "clock", "recent", "reading", "spaces", "today", "note", "news", "vault"].map(String::from).to_vec(),
            home_order: Vec::new(),
            home_wide: Vec::new(),
            snow_yard: None,
            saved_looks: Vec::new(),
            saved_layouts: Vec::new(),
            download_limit_kbps: 0,
            clipboard_links: false,
            recall: false,
            compact_bar: true,
            bookmarks_bar: false,
            auto_lock: AutoLock::OnClose,
            clipboard_clear_secs: 0,
            workspaces: Default::default(),
            ring: ["private", "summarize", "xray", "ghost"].map(String::from).to_vec(),
            toolbar: vec!["lock".into()],
            tab_width: 208,
            rail_width: 224,
            panel_width: 400,
            peek_alt_click: true,
            mini_links: false,
            site_rules: Vec::new(),
            duplicate_hint: true,
            ask_many_tabs: false,
            daily_rates: false,
            auto_pip: false,
            tab_islands: false,
            never_sleep: Vec::new(),
            battery_saver: true,
            heavy_alert: false,
        }
    }
}
