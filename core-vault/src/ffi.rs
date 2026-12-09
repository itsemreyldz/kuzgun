//! UniFFI surface for the Android (Kotlin) and iOS (Swift) clients.
//!
//! One [`KuzgunCore`] object owns the vault session and the shield for a data
//! directory. It mirrors the desktop IPC commands one-to-one, so every client
//! shares the same rules, the same error codes and the same JSON shapes
//! (`VaultData` / `Settings` / `Theme` are exchanged as JSON strings, which
//! keeps the foreign-language side free of generated model churn).
//!
//! The password crosses the FFI boundary as a `String`; the Rust copy is
//! zeroized immediately after key derivation, but the managed-runtime copy
//! (JVM / Swift) is outside our control. Clients should pass it straight from
//! the input field and drop the reference.

mod droplink;
mod mobile;
mod pairing;

use crate::{
    filter_cache::{load_persisted_filters, persist_filters},
    library,
    migrator::{Settings, Theme},
    shield::{Request, ResourceType, Shield},
    summarize,
    updater::{pubkey_from_b64, HttpFetcher, Updater, UpdaterConfig, CORE_UPDATE_PUBKEY_B64},
    Error, Vault,
};
use parking_lot::Mutex;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{SystemTime, UNIX_EPOCH},
};
use zeroize::Zeroizing;

/// Sentences returned by [`KuzgunCore::summarize_url`].
const SUMMARY_SENTENCES: usize = 5;

// ───────────────────────────── errors ─────────────────────────────

/// Every failure carries the same stable `code` the desktop UI receives
/// (`wrong_password`, `locked`, `invalid_input`, `network`, …) plus a message.
#[derive(Debug, uniffi::Error)]
pub enum KuzgunError {
    // Not `message`: that name clashes with Kotlin's `Throwable.message`.
    Failed { code: String, detail: String },
}

impl std::fmt::Display for KuzgunError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let KuzgunError::Failed { code, detail } = self;
        write!(f, "{code}: {detail}")
    }
}

impl std::error::Error for KuzgunError {}

impl From<Error> for KuzgunError {
    fn from(e: Error) -> Self {
        KuzgunError::Failed { code: e.code().to_string(), detail: e.to_string() }
    }
}

fn locked() -> KuzgunError {
    KuzgunError::Failed { code: "locked".into(), detail: "vault is locked".into() }
}

type FfiResult<T> = Result<T, KuzgunError>;

// ───────────────────────────── records ─────────────────────────────

/// Decrypted vault state. `data_json` is a serialized `VaultData`.
#[derive(Debug, Clone, uniffi::Record)]
pub struct VaultSnapshot {
    pub data_json: String,
    pub generation: u64,
    /// A damaged slot was healed from the other one on this unlock.
    pub recovered: bool,
    pub migrated_from: Option<u32>,
    /// The derived key is pinned in RAM (`mlock`); `false` means best effort.
    pub key_locked: bool,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct ShieldVerdict {
    pub blocked: bool,
    /// `ad`, `tracker`, `fingerprint`, `cookie` or `malware` when blocked.
    pub category: Option<String>,
    pub rule: Option<String>,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct ShieldEventRecord {
    pub seq: u64,
    pub ts_ms: u64,
    pub kind: String,
    pub target: String,
    pub source: Option<String>,
    pub rule: String,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct ShieldStats {
    pub enabled: bool,
    pub rules: u32,
    pub exceptions: u32,
    pub list_version: Option<String>,
    pub blocked_total: u64,
    pub ads: u64,
    pub trackers: u64,
    pub fingerprints: u64,
    pub cookies: u64,
    pub malware: u64,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct FilterRefresh {
    pub serial: u64,
    pub version: Option<String>,
    pub rules: u32,
    pub exceptions: u32,
    pub skipped: u32,
}

#[derive(Debug, Clone, uniffi::Record)]
pub struct PageSummaryRecord {
    pub title: Option<String>,
    pub sentences: Vec<String>,
    pub word_count: u32,
    pub kind: String,
    pub channel: Option<String>,
}

impl From<summarize::PageSummary> for PageSummaryRecord {
    fn from(s: summarize::PageSummary) -> Self {
        Self {
            title: s.title,
            sentences: s.sentences,
            word_count: u32::try_from(s.word_count).unwrap_or(u32::MAX),
            kind: s.kind,
            channel: s.channel,
        }
    }
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn category_name(c: crate::shield::Category) -> String {
    use crate::shield::Category::*;
    match c {
        Ad => "ad",
        Tracker => "tracker",
        Fingerprint => "fingerprint",
        Cookie => "cookie",
        Malware => "malware",
    }
    .to_string()
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn secret(password: String) -> Zeroizing<Vec<u8>> {
    Zeroizing::new(password.into_bytes())
}

// ───────────────────────────── object ─────────────────────────────

#[derive(uniffi::Object)]
pub struct KuzgunCore {
    data_dir: PathBuf,
    vault: Mutex<Option<Vault>>,
    shield: Arc<Shield>,
    filter_serial: AtomicU64,
    /// The pairing window of this phone, while one is open.
    pairing: Mutex<Option<Arc<pairing::Pairing>>>,
    /// The drop link to the user's computer, while one is open; it ends when the vault locks.
    link: Mutex<Option<Arc<droplink::DropLink>>>,
}

#[uniffi::export]
impl KuzgunCore {
    /// Open (or prepare) the data directory. Starts the shield from the
    /// built-in baseline, upgraded to the cached list when one exists.
    #[uniffi::constructor]
    pub fn new(data_dir: String) -> Arc<Self> {
        let data_dir = PathBuf::from(data_dir);
        let shield = Arc::new(Shield::with_defaults());
        let serial = load_persisted_filters(&shield, &data_dir);
        Arc::new(Self {
            data_dir,
            vault: Mutex::new(None),
            shield,
            filter_serial: AtomicU64::new(serial),
            pairing: Mutex::new(None),
            link: Mutex::new(None),
        })
    }

    // ── vault ──

    pub fn vault_exists(&self) -> bool {
        Vault::exists(&self.data_dir)
    }

    pub fn is_unlocked(&self) -> bool {
        self.vault.lock().is_some()
    }

    /// Create a new vault and unlock it.
    pub fn create_vault(&self, password: String) -> FfiResult<VaultSnapshot> {
        let pw = secret(password);
        let vault = Vault::create(&self.data_dir, &pw)?;
        self.install(vault)
    }

    pub fn unlock(&self, password: String) -> FfiResult<VaultSnapshot> {
        let pw = secret(password);
        let vault = Vault::unlock(&self.data_dir, &pw)?;
        self.install(vault)
    }

    /// Make this device's vault from a `.kuzgun-vault` file made on another one.
    pub fn restore_package(&self, package: Vec<u8>, password: String) -> FfiResult<VaultSnapshot> {
        let pw = secret(password);
        let vault = crate::recovery::restore_into(std::path::Path::new(&self.data_dir), &package, &pw)?;
        self.install(vault)
    }

    /// Drop the session; the key is wiped from RAM. An open pairing window closes with it.
    pub fn lock(&self) {
        self.close_pairing();
        if let Some(link) = self.link.lock().take() {
            link.hang_up();
        }
        *self.vault.lock() = None;
    }

    pub fn snapshot(&self) -> Option<VaultSnapshot> {
        self.vault.lock().as_ref().and_then(|v| snapshot_of(v).ok())
    }

    pub fn change_password(&self, new_password: String) -> FfiResult<VaultSnapshot> {
        let pw = secret(new_password);
        self.with_vault(|v| {
            v.change_password(&pw)?;
            snapshot_of(v)
        })
    }

    /// `settings_json` is a serialized `Settings`.
    pub fn update_settings(&self, settings_json: String) -> FfiResult<VaultSnapshot> {
        let settings = serde_json::from_str::<Settings>(&settings_json).map_err(Error::from)?.validated()?;
        self.shield.set_enabled(settings.shield_enabled);
        self.with_vault(|v| {
            library::apply_settings(v.data_mut(), settings, now_ms());
            v.save()?;
            snapshot_of(v)
        })
    }

    /// `theme_json` is a serialized `Theme`; colours are validated and the
    /// glass opacity clamped exactly as on desktop.
    pub fn update_theme(&self, theme_json: String) -> FfiResult<VaultSnapshot> {
        let theme: Theme = serde_json::from_str(&theme_json).map_err(Error::from)?;
        let theme = theme.validated()?;
        self.with_vault(|v| {
            library::apply_theme(v.data_mut(), theme, now_ms());
            v.save()?;
            snapshot_of(v)
        })
    }

    pub fn add_bookmark(&self, title: String, url: String) -> FfiResult<VaultSnapshot> {
        self.with_vault(|v| {
            library::add_bookmark(v.data_mut(), &title, &url, "", now_ms())?;
            v.save()?;
            snapshot_of(v)
        })
    }

    pub fn remove_bookmark(&self, id: String) -> FfiResult<VaultSnapshot> {
        self.with_vault(|v| {
            library::remove_bookmark(v.data_mut(), &id, now_ms());
            v.save()?;
            snapshot_of(v)
        })
    }

    // ── shield ──

    /// `resource_type`: `document`, `subdocument`, `script`, `image`,
    /// `stylesheet`, `font`, `media`, `xhr`, `websocket`, `ping`; anything
    /// else is treated as `other`.
    pub fn shield_check(&self, url: String, source_url: Option<String>, resource_type: String) -> ShieldVerdict {
        let resource_type = serde_json::from_value(serde_json::Value::String(resource_type))
            .unwrap_or(ResourceType::Other);
        let verdict = self.shield.check(&Request { url: &url, source_url: source_url.as_deref(), resource_type });
        match verdict {
            crate::shield::Verdict::Allow => ShieldVerdict { blocked: false, category: None, rule: None },
            crate::shield::Verdict::Block { category, rule } => {
                ShieldVerdict { blocked: true, category: Some(category_name(category)), rule: Some(rule) }
            }
        }
    }

    /// `true` if the cookie may be stored.
    pub fn shield_check_cookie(&self, page_url: String, cookie_domain: String) -> bool {
        self.shield.check_cookie(&page_url, &cookie_domain)
    }

    pub fn shield_report_fingerprint(&self, source: String, api: String) {
        self.shield.report_fingerprint(&source, &api);
    }

    /// Record a block made by the host web engine. `category` is one of
    /// `ad`, `tracker`, `fingerprint`, `cookie`, `malware`; anything else
    /// is rejected with `invalid_input`.
    pub fn shield_report_block(
        &self,
        category: String,
        target: String,
        source: Option<String>,
        rule: String,
    ) -> FfiResult<()> {
        let kind = serde_json::from_value(serde_json::Value::String(category))
            .map_err(|_| Error::InvalidInput("unknown shield category"))?;
        self.shield.report_external_block(kind, &target, source.as_deref(), &rule);
        Ok(())
    }

    pub fn shield_events_since(&self, after: u64) -> Vec<ShieldEventRecord> {
        self.shield
            .events_since(after)
            .into_iter()
            .map(|e| ShieldEventRecord {
                seq: e.seq,
                ts_ms: e.ts_ms,
                kind: category_name(e.kind),
                target: e.target,
                source: e.source,
                rule: e.rule,
            })
            .collect()
    }

    pub fn shield_stats(&self) -> ShieldStats {
        let s = self.shield.stats();
        ShieldStats {
            enabled: s.enabled,
            rules: count(s.rules),
            exceptions: count(s.exceptions),
            list_version: s.list_version,
            blocked_total: s.blocked_total,
            ads: s.ads,
            trackers: s.trackers,
            fingerprints: s.fingerprints,
            cookies: s.cookies,
            malware: s.malware,
        }
    }

    pub fn shield_set_enabled(&self, enabled: bool) {
        self.shield.set_enabled(enabled);
    }

    /// JavaScript to inject into every frame before page scripts run.
    pub fn fingerprint_guard_script(&self) -> String {
        self.shield.fingerprint_guard_script().to_string()
    }

    /// Ghost Mode: clear X-Ray telemetry and counters. With `lock_vault` the
    /// session key is wiped as well. (Clearing the web view's cookies and
    /// cache is the host app's job.)
    pub fn ghost_burn(&self, lock_vault: bool) {
        self.shield.burn();
        if lock_vault {
            self.lock();
        }
    }

    // ── updates & summaries (network) ──

    /// Have the user's computer summarize `text` over the live bridge: `target`
    /// is the bridge link shown there. Blocking: call from a background thread.
    pub fn summarize_on_computer(&self, target: String, code: String, text: String) -> FfiResult<String> {
        if !self.is_unlocked() {
            return Err(locked());
        }
        Ok(crate::mesh::ask_summary(&target, &code, &text, std::time::Duration::from_secs(200))?)
    }

    /// Fetch the signed manifest and hot-reload a newer filter list. Blocking:
    /// call from a background thread / coroutine / `Task`.
    pub fn refresh_filters(&self) -> FfiResult<Option<FilterRefresh>> {
        let key = pubkey_from_b64(CORE_UPDATE_PUBKEY_B64)?;
        let cfg = UpdaterConfig::new(key, env!("CARGO_PKG_VERSION"));
        let installed = self.filter_serial.load(Ordering::SeqCst);
        let Some(u) = Updater::new(cfg, HttpFetcher::new()).refresh_filters(&self.shield, installed)? else {
            return Ok(None);
        };
        persist_filters(&self.data_dir, &u.text, u.serial).map_err(Error::from)?;
        self.filter_serial.fetch_max(u.serial, Ordering::SeqCst);
        if let Some(v) = self.vault.lock().as_mut() {
            v.data_mut().filter_serial = u.serial;
            v.save()?;
        }
        Ok(Some(FilterRefresh {
            serial: u.serial,
            version: u.report.version,
            rules: count(u.report.rules),
            exceptions: count(u.report.exceptions),
            skipped: count(u.report.skipped),
        }))
    }

    /// "Sayfayı Özetle" for a page the device fetches itself (https only,
    /// shield-checked). Blocking.
    pub fn summarize_url(&self, url: String) -> FfiResult<PageSummaryRecord> {
        Ok(summarize::fetch_summary(&url, &self.shield, SUMMARY_SENTENCES)?.into())
    }
}

impl KuzgunCore {
    fn install(&self, vault: Vault) -> FfiResult<VaultSnapshot> {
        self.shield.set_enabled(vault.data().settings.shield_enabled);
        let snap = snapshot_of(&vault)?;
        *self.vault.lock() = Some(vault);
        Ok(snap)
    }

    fn with_vault<T>(&self, f: impl FnOnce(&mut Vault) -> Result<T, Error>) -> FfiResult<T> {
        let mut guard = self.vault.lock();
        let vault = guard.as_mut().ok_or_else(locked)?;
        Ok(f(vault)?)
    }
}

fn snapshot_of(v: &Vault) -> Result<VaultSnapshot, Error> {
    Ok(VaultSnapshot {
        // Saved logins never cross into the host app.
        data_json: serde_json::to_string(&v.data().public_view())?,
        generation: v.generation(),
        recovered: v.recovered(),
        migrated_from: v.migrated_from(),
        key_locked: v.key_is_locked(),
    })
}

// ───────────────────────────── free functions ─────────────────────────────

/// Summarise HTML the host already has (e.g. from the web view's DOM).
#[uniffi::export]
pub fn summarize_html_text(html: String, max_sentences: u32) -> PageSummaryRecord {
    summarize::summarize_html(&html, max_sentences as usize).into()
}

/// Version of the Rust core.
#[uniffi::export]
pub fn core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg(test)]
mod tests;
