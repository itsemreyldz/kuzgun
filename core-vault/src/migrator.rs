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
use crate::automation::{Macro, Watcher};
use crate::records::{Card, Document, SecureNote, Snapshot};
use crate::sites::SitePrefs;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashSet;

pub const CURRENT_SCHEMA: u32 = 6;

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
        }
    }
}

/// Outcome of [`migrate`].
#[derive(Debug, Clone, PartialEq)]
pub struct Migrated {
    pub data: VaultData,
    /// Schema version the payload had before migrating.
    pub from_version: u32,
    pub changed: bool,
}

type Step = fn(Value) -> Result<Value>;

/// `MIGRATIONS[n]` upgrades schema `n + 1` to `n + 2`.
const MIGRATIONS: &[Step] = &[v1_to_v2, v2_to_v3, v3_to_v4, v4_to_v5, v5_to_v6];

fn obj(v: &mut Value) -> Result<&mut Map<String, Value>> {
    v.as_object_mut()
        .ok_or_else(|| Error::Migration("vault payload is not a JSON object".into()))
}

fn v1_to_v2(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;

    // theme_accent -> theme { accent, ghost_accent, glass_opacity }
    let defaults = Theme::default();
    let accent = root
        .remove("theme_accent")
        .and_then(|a| a.as_str().map(str::to_owned))
        .unwrap_or(defaults.accent);
    root.insert(
        "theme".into(),
        json!({ "accent": accent, "ghost_accent": defaults.ghost_accent, "glass_opacity": defaults.glass_opacity }),
    );

    // settings gain the new switches (existing values are preserved)
    let mut settings = match root.remove("settings") {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    };
    let d = Settings::default();
    settings.entry("block_third_party_cookies").or_insert(json!(d.block_third_party_cookies));
    settings.entry("fingerprint_guard").or_insert(json!(d.fingerprint_guard));
    settings.entry("ghost_decoy").or_insert(json!("news"));
    root.insert("settings".into(), Value::Object(settings));

    // bookmarks gain stable ids + timestamps
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    if let Some(Value::Array(items)) = root.remove("bookmarks") {
        for item in items {
            let title = item.get("title").and_then(Value::as_str).unwrap_or_default().to_owned();
            let url = item.get("url").and_then(Value::as_str).unwrap_or_default().to_owned();
            if url.is_empty() {
                continue; // an entry without a URL carries no information
            }
            let base = blake3_hex(format!("{url}\n{title}").as_bytes())[..16].to_string();
            let mut id = base.clone();
            let mut n = 1;
            while !seen.insert(id.clone()) {
                id = format!("{base}-{n}");
                n += 1;
            }
            out.push(json!({ "id": id, "title": title, "url": url, "created_ms": 0 }));
        }
    }
    root.insert("bookmarks".into(), Value::Array(out));
    root.insert("schema_version".into(), json!(2));
    Ok(v)
}

fn v2_to_v3(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;
    // Only an untouched factory theme follows the redesign; custom colours stay.
    let factory = root.get("theme").is_some_and(|t| {
        let is = |k: &str, want: &str| t.get(k).and_then(Value::as_str).is_some_and(|c| c.eq_ignore_ascii_case(want));
        is("accent", V2_THEME.0) && is("ghost_accent", V2_THEME.1)
    });
    if factory {
        root.insert("theme".into(), serde_json::to_value(Theme::default())?);
    }
    // Every new collection and setting has a serde default.
    root.insert("schema_version".into(), json!(3));
    Ok(v)
}

fn v3_to_v4(mut v: Value) -> Result<Value> {
    // Every new setting has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(4));
    Ok(v)
}

fn v4_to_v5(mut v: Value) -> Result<Value> {
    let root = obj(&mut v)?;
    // A bookmark was last changed when it was made, as far as anyone knows.
    if let Some(Value::Array(items)) = root.get_mut("bookmarks") {
        for item in items.iter_mut().filter_map(Value::as_object_mut) {
            let created = item.get("created_ms").cloned().unwrap_or(json!(0));
            item.entry("updated_ms").or_insert(created);
        }
    }
    // Settings the user changed must win over an untouched vault when syncing.
    let customised = |value: Option<&Value>, factory: Value| {
        value.and_then(Value::as_object).is_some_and(|m| m.iter().any(|(k, v)| factory.get(k).is_some_and(|d| d != v)))
    };
    if customised(root.get("settings"), serde_json::to_value(Settings::default())?) {
        root.insert("settings_updated_ms".into(), json!(1));
    }
    if customised(root.get("theme"), serde_json::to_value(Theme::default())?) {
        root.insert("theme_updated_ms".into(), json!(1));
    }
    root.insert("schema_version".into(), json!(5));
    Ok(v)
}

fn v5_to_v6(mut v: Value) -> Result<Value> {
    // Every new field has a serde default.
    obj(&mut v)?.insert("schema_version".into(), json!(6));
    Ok(v)
}

/// Upgrade an arbitrary decoded payload to the current schema.
pub fn migrate(mut value: Value) -> Result<Migrated> {
    let from = value
        .get("schema_version")
        .and_then(Value::as_u64)
        .ok_or_else(|| Error::Migration("missing or invalid schema_version".into()))?;
    if from == 0 {
        return Err(Error::Migration("schema_version 0 is invalid".into()));
    }
    if from > CURRENT_SCHEMA as u64 {
        return Err(Error::UnsupportedVersion(from.min(u32::MAX as u64) as u32));
    }
    let from = from as u32;
    for version in from..CURRENT_SCHEMA {
        value = MIGRATIONS[(version - 1) as usize](value)?;
    }
    let data: VaultData = serde_json::from_value(value)
        .map_err(|e| Error::Migration(format!("payload does not match schema: {e}")))?;
    Ok(Migrated { data, from_version: from, changed: from != CURRENT_SCHEMA })
}

/// Decode raw plaintext bytes and migrate them.
pub fn migrate_bytes(plaintext: &[u8]) -> Result<Migrated> {
    migrate(serde_json::from_slice(plaintext)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The mobile clients save the whole of `Settings` and `Theme`: a key they do not
    /// know would silently go back to its default.
    #[test]
    fn the_mobile_models_mirror_every_setting() {
        let android = include_str!("../../android-client/app/src/main/java/com/kuzgun/browser/model/VaultModels.kt");
        let ios = include_str!("../../ios-client/Sources/KuzgunLogic/VaultModels.swift");
        let settings = serde_json::to_value(Settings::default()).unwrap();
        let theme = serde_json::to_value(Theme::default()).unwrap();
        for key in settings.as_object().unwrap().keys().chain(theme.as_object().unwrap().keys()) {
            let camel = key.split('_').enumerate().fold(String::new(), |mut out, (i, word)| {
                let mut chars = word.chars();
                match chars.next() {
                    Some(first) if i > 0 => out.extend(first.to_uppercase().chain(chars)),
                    _ => out.push_str(word),
                }
                out
            });
            assert!(android.contains(&format!("val {camel}:")), "Android lacks {key}");
            assert!(ios.contains(&format!("var {camel}:")), "iOS lacks {key}");
        }
    }

    fn v1() -> Value {
        json!({
            "schema_version": 1,
            "settings": { "auto_update": false, "shield_enabled": true },
            "theme_accent": "#112233",
            "bookmarks": [
                { "title": "Örnek Site", "url": "https://ornek.com.tr/" },
                { "title": "Örnek Site", "url": "https://ornek.com.tr/" },
                { "title": "no url" },
                { "title": "B", "url": "https://b.example/" }
            ],
            "filter_serial": 9
        })
    }

    #[test]
    fn v1_is_upgraded_field_by_field() {
        let m = migrate(v1()).unwrap();
        assert!(m.changed);
        assert_eq!(m.from_version, 1);
        let d = m.data;
        assert_eq!(d.schema_version, CURRENT_SCHEMA);
        assert!(!d.settings.auto_update, "existing settings are preserved");
        assert!(d.settings.shield_enabled);
        assert!(d.settings.block_third_party_cookies);
        assert!(d.settings.fingerprint_guard);
        assert_eq!(d.settings.ghost_decoy, DecoyKind::News);
        assert_eq!(d.theme.accent, "#112233");
        assert_eq!(d.theme.ghost_accent, "#E11D48", "a customised accent survives; the alert colour follows the factory default");
        assert_eq!(d.filter_serial, 9);
        assert_eq!(d.bookmarks.len(), 3, "entry without url dropped");
        assert_eq!(d.bookmarks[0].title, "Örnek Site");
        assert_ne!(d.bookmarks[0].id, d.bookmarks[1].id, "duplicate content gets unique ids");
        assert_eq!(d.bookmarks[0].id.len(), 16);
    }

    #[test]
    fn migration_is_deterministic() {
        assert_eq!(migrate(v1()).unwrap(), migrate(v1()).unwrap());
    }

    #[test]
    fn minimal_v1_payload_gets_defaults() {
        let m = migrate(json!({ "schema_version": 1 })).unwrap();
        assert_eq!(m.data, VaultData::default());
    }

    #[test]
    fn current_schema_passes_through_unchanged() {
        let data = VaultData::default();
        let m = migrate_bytes(&data.to_bytes().unwrap()).unwrap();
        assert!(!m.changed);
        assert_eq!(m.from_version, CURRENT_SCHEMA);
        assert_eq!(m.data, data);
    }

    #[test]
    fn migrated_output_round_trips_through_bytes() {
        let d = migrate(v1()).unwrap().data;
        let again = migrate_bytes(&d.to_bytes().unwrap()).unwrap();
        assert!(!again.changed);
        assert_eq!(again.data, d);
    }

    #[test]
    fn future_zero_missing_and_malformed_versions_are_rejected() {
        assert!(matches!(migrate(json!({ "schema_version": 7 })), Err(Error::UnsupportedVersion(7))));
        assert!(matches!(
            migrate(json!({ "schema_version": 99999999999u64 })),
            Err(Error::UnsupportedVersion(_))
        ));
        for bad in [
            json!({ "schema_version": 0 }),
            json!({}),
            json!({ "schema_version": "2" }),
            json!({ "schema_version": -1 }),
            json!([1, 2, 3]),
            json!(null),
            json!("text"),
        ] {
            assert!(matches!(migrate(bad.clone()), Err(Error::Migration(_))), "{bad}");
        }
        assert!(migrate_bytes(b"not json").is_err());
        assert!(migrate_bytes(b"").is_err());
    }

    #[test]
    fn wrongly_typed_fields_fail_cleanly_instead_of_panicking() {
        let r = migrate(json!({ "schema_version": 2, "bookmarks": "oops" }));
        assert!(matches!(r, Err(Error::Migration(_))));
        let r = migrate(json!({ "schema_version": 1, "bookmarks": 5, "settings": [1] }));
        assert!(r.is_ok(), "v1 junk is normalised away: {r:?}");
    }

    #[test]
    fn v2_gains_library_fields_and_the_new_factory_theme() {
        let v2 = json!({
            "schema_version": 2,
            "settings": { "auto_update": false },
            "theme": { "accent": "#00ffb4", "ghost_accent": "#FF2A5F", "glass_opacity": 0.72 },
            "bookmarks": [{ "id": "a", "title": "A", "url": "https://a.example/", "created_ms": 4 }]
        });
        let m = migrate(v2).unwrap();
        assert_eq!((m.from_version, m.changed), (2, true));
        let d = m.data;
        assert_eq!(d.theme, Theme::default());
        assert_eq!(d.bookmarks[0].folder, "");
        assert!(d.history.is_empty() && d.session.is_empty() && d.folders.is_empty() && d.shield_exceptions.is_empty());
        assert!(!d.settings.auto_update);
        assert!(d.settings.save_history && d.settings.memory_saver && d.settings.preconnect);
        assert_eq!(d.settings.sleep_after_minutes, 15);

        let custom = json!({ "schema_version": 2, "theme": { "accent": "#4CC9FF", "ghost_accent": "#FF2A5F", "glass_opacity": 0.5 } });
        assert_eq!(migrate(custom).unwrap().data.theme.accent, "#4CC9FF");
    }

    #[test]
    fn v3_gains_the_new_switches_with_dpi_off() {
        let v3 = json!({ "schema_version": 3, "settings": { "preconnect": false }, "history": [] });
        let m = migrate(v3).unwrap();
        assert_eq!((m.from_version, m.changed), (3, true));
        let s = m.data.settings;
        assert!(!s.preconnect, "existing settings are preserved");
        assert!(s.search_cockpit && s.cookie_banners && s.youtube_cleaner && s.game_mode_auto);
        assert!(!s.dpi_optimize, "network optimisation is opt-in");
        assert_eq!(m.data.hardware_seed, 0);
    }

    #[test]
    fn v4_gains_an_empty_password_list_and_change_times() {
        let v4 = json!({
            "schema_version": 4,
            "settings": { "preconnect": false },
            "theme": serde_json::to_value(Theme::default()).unwrap(),
            "bookmarks": [{ "id": "a", "title": "A", "url": "https://a.example/", "created_ms": 40 }]
        });
        let d = migrate(v4).unwrap().data;
        assert!(d.passwords.is_empty() && d.sync_marks.is_empty());
        assert_eq!(d.bookmarks[0].updated_ms, 40);
        assert!(!d.settings.extensions_enabled, "extensions are opt-in");
        assert_eq!(d.settings_updated_ms, 1, "changed settings outrank factory ones");
        assert_eq!(d.theme_updated_ms, 0, "an untouched theme does not");
    }

    #[test]
    fn v5_gains_the_new_switches_without_touching_the_rest() {
        let v5 = json!({
            "schema_version": 5,
            "settings": { "preconnect": false },
            "theme": { "accent": "#4CC9FF", "ghost_accent": "#E11D48", "glass_opacity": 0.5 }
        });
        let d = migrate(v5).unwrap().data;
        let s = d.settings;
        assert!(!s.preconnect, "existing settings are preserved");
        assert!(s.show_status_bar && s.strip_tracking && s.lookalike_warning && s.capture_guard);
        assert!(!s.vertical_tabs && !s.group_tabs && s.auto_duck);
        assert_eq!((d.theme.preset, d.theme.accent.as_str()), (ThemePreset::Onyx, "#4CC9FF"));
        assert!(d.snoozed.is_empty() && d.notes.is_empty() && d.cards.is_empty());
    }

    #[test]
    fn the_public_view_has_no_notes_or_cards() {
        let mut d = VaultData::default();
        let (mut note, mut card) = (SecureNote::default(), Card::default());
        (note.body, card.number) = ("HUNTER-NOTE".into(), "HUNTER-CARD".into());
        d.notes.push(note);
        d.cards.push(card);
        assert!(!serde_json::to_string(&d.public_view()).unwrap().contains("HUNTER"));
    }

    #[test]
    fn the_public_view_has_no_saved_logins() {
        let mut d = VaultData::default();
        let mut login = Credential::default();
        (login.password, login.username) = ("HUNTER-PASS".into(), "HUNTER-USER".into());
        d.passwords.push(login);
        d.sync_marks.push(SyncMark { kind: MarkKind::Password, key: "k".into(), at: 1, deleted: true });
        let view = d.public_view();
        assert!(view.passwords.is_empty() && view.sync_marks.is_empty());
        assert!(!serde_json::to_string(&view).unwrap().contains("HUNTER"));
    }

    #[test]
    fn migration_table_covers_every_step() {
        assert_eq!(MIGRATIONS.len() as u32, CURRENT_SCHEMA - 1);
    }
}

#[cfg(test)]
mod validation_tests {
    use super::*;

    fn theme(accent: &str, ghost: &str, glass: f32) -> Theme {
        Theme { preset: ThemePreset::Onyx, accent: accent.into(), ghost_accent: ghost.into(), glass_opacity: glass }
    }

    #[test]
    fn theme_validation_rejects_bad_colors_and_clamps_opacity() {
        assert_eq!(theme("#00FFB4", "#ff2a5f", 2.0).validated().unwrap().glass_opacity, 0.95);
        for bad in ["00FFB4", "#00FFB", "#00FFB4F", "#GGGGGG", "red", "", "#00FFB4;}"] {
            assert!(theme(bad, "#FF2A5F", 0.7).validated().is_err(), "{bad:?}");
            assert!(theme("#00FFB4", bad, 0.7).validated().is_err(), "{bad:?}");
        }
        assert!(theme("#00FFB4", "#FF2A5F", f32::NAN).validated().is_err());
        assert!(theme("#00FFB4", "#FF2A5F", f32::INFINITY).validated().is_err());
        assert_eq!(theme("#00FFB4", "#FF2A5F", -5.0).validated().unwrap().glass_opacity, 0.3);
    }

    #[test]
    fn bookmark_validation() {
        assert!(Bookmark::checked("T", "https://kuzgun.example/a?b=1", 1).is_ok());
        assert!(Bookmark::checked("T", "  http://localhost:3000  ", 1).is_ok());
        for bad in ["", "javascript:alert(1)", "file:///etc/passwd", "ftp://x.org/", "https://", "not a url",
                    "https://a b.com/", "https://x.org/\nHost: evil", "data:text/html,hi"] {
            assert!(Bookmark::checked("T", bad, 1).is_err(), "{bad:?}");
        }
        assert!(Bookmark::checked("T", &format!("https://x.org/{}", "a".repeat(3000)), 1).is_err());
        let long = "ş".repeat(500);
        assert_eq!(Bookmark::checked(&long, "https://x.org/", 1).unwrap().title.chars().count(), 200);
        assert_eq!(Bookmark::checked("   ", "https://x.org/", 1).unwrap().title, "https://x.org/");
        let a = Bookmark::checked("T", "https://x.org/", 1).unwrap();
        let b = Bookmark::checked("T", "https://x.org/", 2).unwrap();
        assert_ne!(a.id, b.id);
        assert_eq!(a.id.len(), 16);
    }
}
