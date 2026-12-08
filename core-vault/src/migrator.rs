//! Vault schema versioning.
//!
//! The decrypted vault payload is JSON carrying a `schema_version`. On unlock
//! the payload is walked forward one version at a time through [`MIGRATIONS`]
//! until it reaches [`CURRENT_SCHEMA`]. Data written by a *newer* client is
//! refused ([`Error::UnsupportedVersion`]) so an old build can never silently
//! downgrade (and thereby destroy) it.
//!
//! * v1 – flat `theme_accent`, bookmarks without ids, minimal settings.
//! * v2 – structured `theme`, bookmark ids + timestamps, cookie / fingerprint
//!   / ghost-decoy settings.
//! * v3 – bookmark folders, encrypted history and session, per-site shield
//!   exceptions, memory-saver / preconnect settings, "Executive Dark" theme.
//! * v4 – page-cleanup, game-mode and DPI settings, hardware-profile seed.
//! * v5 – password manager, sync bookkeeping (change times and deletion
//!   marks), extension switch.
//! * v6 – theme presets, shell layout and protection switches, snoozed tabs,
//!   secure notes and payment cards, site preferences, remembered page content
//!   and the settings that belong to this computer only.

use crate::crypto::blake3_hex;
use crate::passwords::Credential;
use crate::privacy::{BlockedHost, Passkey};
use crate::automation::{Macro, Watcher};
use crate::records::{Card, Document, SecureNote, Snapshot};
use crate::sites::SitePrefs;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashSet;

mod steps;
pub use steps::{Migrated, migrate, migrate_bytes};

pub const CURRENT_SCHEMA: u32 = 9;

/// Factory theme of schema 2; vaults still carrying it move to the new default.
const V2_THEME: (&str, &str) = ("#00FFB4", "#FF2A5F");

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Bookmark {
    pub id: String,
    pub title: String,
    pub url: String,
    #[serde(default)]
    pub created_ms: u64,
    /// Folder name; empty means the top level.
    #[serde(default)]
    pub folder: String,
    /// Last change, for sync conflicts.
    #[serde(default)]
    pub updated_ms: u64,
    /// The user's own words about the page.
    #[serde(default)]
    pub note: String,
    /// A small picture for the card view, as a `data:image/…` address; empty = none.
    #[serde(default)]
    pub cover: String,
}

/// A web app pinned to the left edge.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DockApp {
    pub url: String,
    pub title: String,
}

/// Requests the shield blocked on one day (days since 1970, UTC).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct DayCount {
    pub day: u32,
    pub blocked: u64,
}

/// One visited address (deduplicated; `visits` counts repeats).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub url: String,
    pub title: String,
    pub last_visit_ms: u64,
    #[serde(default)]
    pub visits: u32,
}

/// A tab to offer again after the next unlock. Private tabs are never stored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionTab {
    pub url: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub tag: Option<String>,
    /// Work space the tab belongs to; empty = everyday browsing.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub space: String,
    /// Account container the tab opens in; empty = the everyday profile.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub container: String,
}

/// Choices that make sense on this computer only; never synced.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct LocalConfig {
    /// OpenAI-compatible model server run by the user.
    pub ai_endpoint: String,
    pub ai_model: String,
    /// OpenAI-compatible speech-to-text server run by the user.
    pub speech_endpoint: String,
    pub speech_model: String,
    /// The user's ffmpeg, chosen with a file window; empty looks on the PATH.
    pub ffmpeg: String,
}

impl Default for LocalConfig {
    fn default() -> Self {
        Self {
            ai_endpoint: crate::ai::DEFAULT_ENDPOINT.into(),
            ai_model: String::new(),
            speech_endpoint: String::new(),
            speech_model: "whisper-1".into(),
            ffmpeg: String::new(),
        }
    }
}

impl LocalConfig {
    /// Check what the user typed before it is stored.
    pub fn validated(mut self) -> Result<LocalConfig> {
        for endpoint in [&mut self.ai_endpoint, &mut self.speech_endpoint] {
            *endpoint = endpoint.trim().to_string();
            if !endpoint.is_empty() {
                crate::ai::check_endpoint(endpoint)?;
            }
        }
        for name in [&mut self.ai_model, &mut self.speech_model] {
            *name = name.trim().chars().filter(|c| !c.is_control()).take(200).collect();
        }
        Ok(self)
    }
}

/// A tab put away until a chosen time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnoozedTab {
    pub id: String,
    pub url: String,
    #[serde(default)]
    pub title: String,
    pub wake_ms: u64,
}

/// What a [`SyncMark`] is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MarkKind {
    /// Keyed by bookmark id.
    Bookmark,
    /// Keyed by password entry id.
    Password,
    /// Keyed by folder name (case-folded).
    Folder,
    /// Keyed by registrable domain.
    ShieldException,
}

/// "This was deleted / created at that time": lets two vaults agree on removals.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncMark {
    pub kind: MarkKind,
    pub key: String,
    pub at: u64,
    pub deleted: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VaultData {
    pub schema_version: u32,
    #[serde(default)]
    pub settings: Settings,
    #[serde(default)]
    pub theme: Theme,
    #[serde(default)]
    pub bookmarks: Vec<Bookmark>,
    #[serde(default)]
    pub folders: Vec<String>,
    /// Newest first.
    #[serde(default)]
    pub history: Vec<HistoryEntry>,
    #[serde(default)]
    pub session: Vec<SessionTab>,
    /// Registrable domains for which the user switched the shield off.
    #[serde(default)]
    pub shield_exceptions: Vec<String>,
    /// Serial of the filter list currently installed (see updater).
    #[serde(default)]
    pub filter_serial: u64,
    /// Seed of the current hardware profile (`identity`); 0 until first chosen.
    #[serde(default)]
    pub hardware_seed: u32,
    /// Saved logins. Never part of [`VaultData::public_view`].
    #[serde(default)]
    pub passwords: Vec<Credential>,
    #[serde(default)]
    pub sync_marks: Vec<SyncMark>,
    /// Last change of the settings that travel between devices; 0 = factory.
    #[serde(default)]
    pub settings_updated_ms: u64,
    #[serde(default)]
    pub theme_updated_ms: u64,
    /// When the last sync package was written (for "changes only" packages).
    #[serde(default)]
    pub last_sync_export_ms: u64,
    #[serde(default)]
    pub snoozed: Vec<SnoozedTab>,
    /// Free-text secrets. Never part of [`VaultData::public_view`].
    #[serde(default)]
    pub notes: Vec<SecureNote>,
    /// Payment cards. Never part of [`VaultData::public_view`].
    #[serde(default)]
    pub cards: Vec<Card>,
    /// Per-site choices (hidden elements, reading comfort, video).
    #[serde(default)]
    pub sites: Vec<SitePrefs>,
    #[serde(default)]
    pub local: LocalConfig,
    /// What often visited pages showed last time. Never part of [`VaultData::public_view`].
    #[serde(default)]
    pub seen: Vec<SeenPage>,
    /// Never part of [`VaultData::public_view`] (holds file keys).
    #[serde(default)]
    pub documents: Vec<Document>,
    /// Seed of the made-up identities; 0 until first used.
    #[serde(default)]
    pub persona_seed: u32,
    /// Saved articles. Never part of [`VaultData::public_view`] (holds file keys).
    #[serde(default)]
    pub snapshots: Vec<Snapshot>,
    /// Never part of [`VaultData::public_view`] (read through its own command).
    #[serde(default)]
    pub watchers: Vec<Watcher>,
    #[serde(default)]
    pub macros: Vec<Macro>,
    /// Web apps pinned to the left edge (at most four).
    #[serde(default)]
    pub dock: Vec<DockApp>,
    /// Sites pinned to the new-tab page, in the order the user put them.
    #[serde(default)]
    pub pins: Vec<DockApp>,
    /// News feeds of the new-tab page.
    #[serde(default)]
    pub feeds: Vec<DockApp>,
    /// Daily totals for the weekly summary; the last two weeks only.
    #[serde(default)]
    pub blocked_days: Vec<DayCount>,
    /// Sites whose cookies and storage go when their last tab closes.
    #[serde(default)]
    pub shred_sites: Vec<String>,
    #[serde(default)]
    pub blocked_hosts: Vec<BlockedHost>,
    /// The user's own mail address, for aliases of it.
    #[serde(default)]
    pub alias_address: String,
    /// Never part of [`VaultData::public_view`] (private keys).
    #[serde(default)]
    pub passkeys: Vec<Passkey>,
}

/// Fingerprints of a page's paragraphs, to mark what was added since.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeenPage {
    pub url: String,
    pub marks: Vec<u32>,
}

impl Default for VaultData {
    fn default() -> Self {
        Self {
            schema_version: CURRENT_SCHEMA,
            settings: Settings::default(),
            theme: Theme::default(),
            bookmarks: Vec::new(),
            folders: Vec::new(),
            history: Vec::new(),
            session: Vec::new(),
            shield_exceptions: Vec::new(),
            filter_serial: 0,
            hardware_seed: 0,
            passwords: Vec::new(),
            sync_marks: Vec::new(),
            settings_updated_ms: 0,
            theme_updated_ms: 0,
            last_sync_export_ms: 0,
            snoozed: Vec::new(),
            notes: Vec::new(),
            cards: Vec::new(),
            sites: Vec::new(),
            local: LocalConfig::default(),
            seen: Vec::new(),
            documents: Vec::new(),
            persona_seed: 0,
            snapshots: Vec::new(),
            watchers: Vec::new(),
            macros: Vec::new(),
            dock: Vec::new(),
            blocked_days: Vec::new(),
            pins: Vec::new(),
            feeds: Vec::new(),
            shred_sites: Vec::new(),
            blocked_hosts: Vec::new(),
            alias_address: String::new(),
            passkeys: Vec::new(),
        }
    }
}

/// `#RRGGBB` only – the value ends up in CSS and native colour APIs.
pub fn is_hex_color(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

impl Theme {
    /// Validate user-supplied colours and clamp the glass opacity to 0.3–0.95.
    pub fn validated(mut self) -> Result<Theme> {
        if !is_hex_color(&self.accent) || !is_hex_color(&self.ghost_accent) {
            return Err(Error::InvalidInput("colors must be #RRGGBB"));
        }
        if !self.glass_opacity.is_finite() {
            return Err(Error::InvalidInput("glass opacity must be a number"));
        }
        self.glass_opacity = self.glass_opacity.clamp(0.3, 0.95);
        Ok(self)
    }
}

impl Bookmark {
    /// Build a bookmark from user input: http(s) only, no whitespace or
    /// control characters, title capped at 200 chars (falls back to the URL).
    pub fn checked(title: &str, url: &str, created_ms: u64) -> Result<Bookmark> {
        let url = url.trim();
        let ok = url.len() <= 2048
            && !url.chars().any(|c| c.is_whitespace() || c.is_control())
            && url::Url::parse(url)
                .map(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
                .unwrap_or(false);
        if !ok {
            return Err(Error::InvalidInput("bookmark must be a valid http(s) URL"));
        }
        let title: String = title.trim().chars().take(200).collect();
        let title = if title.is_empty() { url.to_string() } else { title };
        let id = blake3_hex(format!("{url}\n{title}\n{created_ms}").as_bytes())[..16].to_string();
        Ok(Bookmark {
            id,
            title,
            url: url.to_string(),
            created_ms,
            folder: String::new(),
            updated_ms: created_ms,
            note: String::new(),
            cover: String::new(),
        })
    }
}

impl VaultData {
    pub fn to_bytes(&self) -> Result<Vec<u8>> {
        Ok(serde_json::to_vec(self)?)
    }

    /// The vault as a UI may hold it: no secrets, no sync bookkeeping.
    /// Fields are listed one by one so a new one needs a decision here.
    pub fn public_view(&self) -> VaultData {
        VaultData {
            schema_version: self.schema_version,
            settings: self.settings.clone(),
            theme: self.theme.clone(),
            bookmarks: self.bookmarks.clone(),
            folders: self.folders.clone(),
            history: self.history.clone(),
            session: self.session.clone(),
            shield_exceptions: self.shield_exceptions.clone(),
            filter_serial: self.filter_serial,
            hardware_seed: self.hardware_seed,
            passwords: Vec::new(),
            sync_marks: Vec::new(),
            settings_updated_ms: self.settings_updated_ms,
            theme_updated_ms: self.theme_updated_ms,
            last_sync_export_ms: self.last_sync_export_ms,
            snoozed: self.snoozed.clone(),
            notes: Vec::new(),
            cards: Vec::new(),
            sites: self.sites.clone(),
            local: self.local.clone(),
            seen: Vec::new(),
            documents: Vec::new(),
            persona_seed: 0,
            snapshots: Vec::new(),
            watchers: Vec::new(),
            macros: self.macros.clone(),
            dock: self.dock.clone(),
            blocked_days: Vec::new(),
            pins: self.pins.clone(),
            feeds: self.feeds.clone(),
            shred_sites: self.shred_sites.clone(),
            blocked_hosts: self.blocked_hosts.clone(),
            alias_address: self.alias_address.clone(),
            passkeys: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod validation_tests;
