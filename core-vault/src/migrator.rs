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
//! * v10 – local page memory: its switch, its key and the model that ranks it.
//! * v11 – project boards; per-site focus, dark and the user's own CSS / JS.
//! * v12 – saved workflows; research topics and their reports.
//! * v13 – the key that signs page integrity proofs.

use crate::blobs::BlobRef;
use crate::capsules::Capsule;
use crate::crypto::blake3_hex;
use crate::passwords::Credential;
use crate::privacy::{BlockedHost, Passkey};
use crate::automation::{Macro, Watcher};
use crate::boards::Board;
use crate::research::{Report, Topic};
use crate::workflows::Workflow;
use crate::records::{Card, Document, SecureNote, Snapshot};
use crate::sites::SitePrefs;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use crate::addons::Addons;
use std::collections::HashSet;

mod settings;
mod steps;
mod theme;
mod moves;
mod yard;
pub use settings::*;
pub use steps::{Migrated, migrate, migrate_bytes};
pub use theme::*;
pub use moves::{Moves, SavedLayout, SavedLook};
pub use yard::*;

pub const CURRENT_SCHEMA: u32 = 16;

/// Factory theme of schema 2; vaults still carrying it move to the new default.
const V2_THEME: (&str, &str) = ("#00FFB4", "#FF2A5F");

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
    /// For a pinned site: the only work space that shows it; empty = every one.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub space: String,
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
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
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
    /// Tunnel the tab goes through; empty = as its work space says.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub tunnel: String,
    /// Name of the group the user put the tab in; empty = none.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub group: String,
}

/// Choices that make sense on this computer only; never synced.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct LocalConfig {
    /// OpenAI-compatible model server run by the user.
    pub ai_endpoint: String,
    pub ai_model: String,
    /// Model that turns page text into vectors; empty ranks by words only.
    pub ai_embed_model: String,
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
            ai_embed_model: String::new(),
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
        for name in [&mut self.ai_model, &mut self.ai_embed_model, &mut self.speech_model] {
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
    /// Opens the files of the local page memory; empty until it is first used.
    #[serde(default)]
    pub recall_key: String,
    #[serde(default)]
    pub boards: Vec<Board>,
    #[serde(default)]
    pub workflows: Vec<Workflow>,
    #[serde(default)]
    pub topics: Vec<Topic>,
    #[serde(default)]
    pub reports: Vec<Report>,
    /// Signs page integrity proofs; empty until the first one. Never part of
    /// [`VaultData::public_view`] (private key).
    #[serde(default)]
    pub proof_key: String,
    /// Built-in add-ons: which are on and what they keep.
    #[serde(default)]
    pub addons: Addons,
    /// The user's own picture for the new tab page. [`VaultData::public_view`] leaves out its key.
    #[serde(default)]
    pub own_wallpaper: Option<BlobRef>,
    /// Saved sessions (`crate::capsules`), read through their own commands.
    #[serde(default)]
    pub capsules: Vec<Capsule>,
    /// The vault came from 2.x and its owner has not closed the note about what is new.
    #[serde(default)]
    pub whats_new: bool,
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
            recall_key: String::new(),
            boards: Vec::new(),
            workflows: Vec::new(),
            topics: Vec::new(),
            reports: Vec::new(),
            proof_key: String::new(),
            addons: Addons::default(),
            own_wallpaper: None,
            whats_new: false,
            capsules: Vec::new(),
        }
    }
}

/// `#RRGGBB` only – the value ends up in CSS and native colour APIs.
pub fn is_hex_color(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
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
            recall_key: String::new(),
            boards: Vec::new(),
            workflows: Vec::new(),
            topics: Vec::new(),
            reports: Vec::new(),
            proof_key: String::new(),
            addons: Addons { on: self.addons.on.clone(), strip: self.addons.strip, space_tunnels: self.addons.space_tunnels.clone(), look: self.addons.look.clone(), ..Addons::default() },
            own_wallpaper: self.own_wallpaper.as_ref().map(|w| BlobRef { id: w.id.clone(), key: String::new() }),
            capsules: Vec::new(),
            whats_new: self.whats_new,
        }
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod validation_tests;
