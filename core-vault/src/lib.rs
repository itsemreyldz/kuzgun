//! # core-vault
//!
//! KUZGUN's shared Rust core. Everything runs on the client device – there is
//! no server component. Modules:
//!
//! * [`memory`]   – locked, zeroizing secret containers
//! * [`crypto`]   – Argon2id + XChaCha20-Poly1305 + BLAKE3
//! * [`storage`]  – crash-safe A/B vault slots
//! * [`shield`]   – tracker / ad blocking, X-Ray telemetry, fingerprint guard
//! * [`updater`]  – Ed25519-signed static manifests, filter hot-reload
//! * [`migrator`] – vault schema versioning
//! * [`library`] – bookmarks, folders, history, saved session
//! * [`summarize`] – on-device extractive page summaries
//! * [`filter_cache`] – offline cache of the last verified filter list
//! * [`import`]   – bookmark import from Chrome / Edge / Brave
//! * [`identity`] – coherent, rotatable hardware profile
//! * [`netguard`] – DNS-over-HTTPS messages, TLS ClientHello fragmentation
//! * [`page_scripts`] – DOM scripts injected into web pages
//! * [`rates`]    – central-bank exchange rates for the address bar
//! * [`records`]  – secure notes, payment cards, snoozed tabs
//! * [`protect`]  – tracking identifiers, imitation addresses, deceptive files
//! * `ffi` (feature `uniffi`) – Kotlin / Swift bindings

pub mod accounts;
pub mod addons;
pub mod ai;
pub mod automation;
pub mod backups;
pub mod blobs;
pub mod capsules;
pub mod site_rules;
pub mod boards;
pub mod redact;
pub mod report;
pub mod rollback;
pub mod research;
pub mod workflows;
pub mod browser_move;
pub mod compare;
pub mod crypto;
pub mod diff;
pub mod feeds;
pub mod filter_cache;
pub mod identity;
pub mod keymap;
pub mod import;
pub mod lang;
pub mod launcher;
pub mod library;
pub mod memory;
pub mod mesh;
pub mod models;
pub mod migrator;
pub mod netguard;
pub mod page_scripts;
pub mod passwords;
pub mod persona;
pub mod privacy;
pub mod proof;
pub mod protect;
pub mod quick_unlock;
pub mod rates;
pub mod recall;
pub mod records;
pub mod sdk;
pub mod recovery;
pub mod shares;
pub mod shield;
pub mod sites;
pub mod storage;
pub mod summarize;
pub mod sync;
pub mod updater;

#[cfg(feature = "uniffi")]
mod ffi;
#[cfg(feature = "uniffi")]
uniffi::setup_scaffolding!();

use std::fmt;

pub type Result<T> = std::result::Result<T, Error>;

/// Every failure the core can report. Messages never contain secrets.
#[derive(Debug)]
pub enum Error {
    /// The OS random number generator failed.
    Random,
    /// Password must not be empty.
    EmptyPassword,
    /// Argon2 rejected its parameters or inputs.
    Kdf(String),
    /// AEAD encryption failed.
    Encrypt,
    /// Wrong password or the ciphertext was tampered with.
    Decrypt,
    /// Structural damage (truncation, bad magic, checksum mismatch, …).
    Corrupted(&'static str),
    /// Data written by a newer, unknown format version.
    UnsupportedVersion(u32),
    /// Caller supplied an invalid argument.
    InvalidInput(&'static str),
    /// A vault already exists where `create` was requested.
    AlreadyExists,
    /// No vault found where `unlock` was requested.
    NoVault,
    Io(std::io::Error),
    Json(serde_json::Error),
    /// Filter list problem.
    Filter(String),
    /// Manifest or signature problem.
    Manifest(String),
    /// Signature did not verify.
    Signature,
    /// Network fetch failed.
    Net(String),
    /// Schema migration failed.
    Migration(String),
    /// The shield refused the address.
    Blocked(String),
}

impl Error {
    /// Stable, machine-readable code shared by every client UI (desktop IPC,
    /// Kotlin and Swift). Messages may change; codes must not.
    pub fn code(&self) -> &'static str {
        match self {
            Error::Decrypt => "wrong_password",
            Error::EmptyPassword => "empty_password",
            Error::NoVault => "no_vault",
            Error::AlreadyExists => "already_exists",
            Error::Corrupted(_) => "corrupted",
            Error::UnsupportedVersion(_) => "unsupported_version",
            Error::InvalidInput(_) => "invalid_input",
            Error::Io(_) => "io",
            Error::Net(_) => "network",
            Error::Signature | Error::Manifest(_) => "signature",
            Error::Json(_) | Error::Migration(_) => "migration",
            Error::Filter(_) => "filter",
            Error::Blocked(_) => "blocked",
            Error::Random | Error::Kdf(_) | Error::Encrypt => "internal",
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Random => write!(f, "secure random generator unavailable"),
            Error::EmptyPassword => write!(f, "password must not be empty"),
            Error::Kdf(m) => write!(f, "key derivation failed: {m}"),
            Error::Encrypt => write!(f, "encryption failed"),
            Error::Decrypt => write!(f, "wrong password or vault was tampered with"),
            Error::Corrupted(m) => write!(f, "vault data corrupted: {m}"),
            Error::UnsupportedVersion(v) => write!(f, "unsupported format version {v}"),
            Error::InvalidInput(m) => write!(f, "invalid input: {m}"),
            Error::AlreadyExists => write!(f, "a vault already exists at this location"),
            Error::NoVault => write!(f, "no vault found at this location"),
            Error::Io(e) => write!(f, "i/o error: {e}"),
            Error::Json(e) => write!(f, "json error: {e}"),
            Error::Filter(m) => write!(f, "filter list error: {m}"),
            Error::Manifest(m) => write!(f, "manifest error: {m}"),
            Error::Signature => write!(f, "signature verification failed"),
            Error::Net(m) => write!(f, "network error: {m}"),
            Error::Blocked(m) => write!(f, "blocked by shield: {m}"),
            Error::Migration(m) => write!(f, "migration error: {m}"),
        }
    }
}

impl std::error::Error for Error {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Error::Io(e) => Some(e),
            Error::Json(e) => Some(e),
            _ => None,
        }
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Io(e)
    }
}

impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Error::Json(e)
    }
}

// ───────────────────────────── re-exports ─────────────────────────────

pub use memory::{SecureBytes, SecureKey};
pub use migrator::{VaultData, CURRENT_SCHEMA};
pub use shield::Shield;
pub use storage::VaultStore;

// ───────────────────────────── Vault facade ─────────────────────────────

use crypto::Salt;
use std::path::{Path, PathBuf};
use zeroize::Zeroizing;

/// An unlocked vault: the derived key stays resident (locked in RAM) so
/// repeated [`Vault::save`] calls do not re-run Argon2.
pub struct Vault {
    store: VaultStore,
    key: SecureKey,
    salt: Salt,
    data: VaultData,
    generation: u64,
    recovered: bool,
    migrated_from: Option<u32>,
    /// When the newest snapshot was taken.
    backed_up_ms: u64,
    restored_from: Option<u64>,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Vault {
    /// `true` if `dir` already contains a vault.
    pub fn exists(dir: impl AsRef<Path>) -> bool {
        let dir = dir.as_ref();
        dir.join(storage::SLOT_A_FILE).exists() || dir.join(storage::SLOT_B_FILE).exists() || !backups::list(dir).is_empty()
    }

    /// Create a new, empty vault protected by `password`.
    pub fn create(dir: impl Into<PathBuf>, password: &[u8]) -> Result<Vault> {
        let dir = dir.into();
        if Vault::exists(&dir) {
            return Err(Error::AlreadyExists);
        }
        let store = VaultStore::open(&dir)?;
        let salt = crypto::generate_salt()?;
        let key = crypto::derive_key(password, &salt)?;
        let mut vault = Vault {
            store,
            key,
            salt,
            data: VaultData::default(),
            generation: 0,
            recovered: false,
            migrated_from: None,
            // A new vault has nothing worth a snapshot yet.
            backed_up_ms: now_ms(),
            restored_from: None,
        };
        vault.save()?;
        Ok(vault)
    }

    /// Unlock an existing vault, transparently migrating older schemas.
    pub fn unlock(dir: impl Into<PathBuf>, password: &[u8]) -> Result<Vault> {
        Self::open_using(dir, None, |salt| crypto::derive_key(password, salt))
    }

    /// Only for an authenticated platform wrapper. The marker cannot be a UTF-8 password.
    pub fn wrap_device_key<T>(&self, wrap: impl FnOnce(&[u8]) -> T) -> T {
        let mut record = Zeroizing::new([0u8; 4 + memory::KEY_LEN]);
        record[..4].copy_from_slice(b"\xffKZ2");
        record[4..].copy_from_slice(self.key.expose());
        wrap(&record[..])
    }

    /// Legacy credentials contain UTF-8 passwords. Never restore a snapshot automatically.
    pub fn unlock_device(dir: impl Into<PathBuf>, record: &[u8], session: bool) -> Result<Vault> {
        Self::open_using(dir, Some(session), |salt| match record.strip_prefix(b"\xffKZ2") {
            Some(key) => SecureKey::from_slice(key),
            None if std::str::from_utf8(record).is_ok() => crypto::derive_key(record, salt),
            None => Err(Error::Decrypt),
        })
    }

    fn open_using(dir: impl Into<PathBuf>, device: Option<bool>, derive: impl FnOnce(&Salt) -> Result<SecureKey>) -> Result<Vault> {
        let dir = dir.into();
        if !Vault::exists(&dir) {
            return Err(Error::NoVault);
        }
        let store = VaultStore::open(&dir)?;
        // No readable slot: the newest whole snapshot stands in. Nothing on disk changes
        // until the password has opened it.
        let (loaded, restored_from) = match store.load() {
            Ok(Some(loaded)) => (loaded, None),
            Err(e @ (Error::Io(_) | Error::InvalidInput(_))) => return Err(e),
            broken if device.is_some() => return Err(broken.err().unwrap_or(Error::NoVault)),
            broken => match backups::list(&dir).into_iter().find_map(|(at, file)| backups::read(&file).map(|payload| (at, payload))) {
                Some((at, payload)) => (storage::Loaded { generation: 0, payload, slot: storage::Slot::A, recovered: true }, Some(at)),
                None => (broken?.ok_or(Error::NoVault)?, None),
            },
        };
        let salt = crypto::peek_salt(&loaded.payload)?;
        let key = derive(&salt)?;
        let plain = crypto::open_with_key(&key, &loaded.payload)?;
        let migrated = migrator::migrate_bytes(&plain)?;
        if device == Some(true) && migrated.data.settings.auto_lock != migrator::AutoLock::Session {
            return Err(Error::Decrypt);
        }
        let mut vault = Vault {
            store,
            key,
            salt,
            data: migrated.data,
            generation: loaded.generation,
            recovered: loaded.recovered,
            migrated_from: migrated.changed.then_some(migrated.from_version),
            backed_up_ms: backups::list(&dir).first().map_or(0, |(at, _)| *at),
            restored_from,
        };
        // It has just been opened: a healthy state worth keeping.
        vault.snapshot(&loaded.payload);
        if migrated.changed {
            // Keep the untouched pre-migration vault next to the new one.
            let backup = dir.join(format!("vault_pre_migration_v{}.bin", migrated.from_version));
            std::fs::write(backup, &loaded.payload)?;
            vault.save()?;
        } else if loaded.recovered {
            vault.save()?; // heal the damaged / stale slot right away
        }
        Ok(vault)
    }

    /// The folder this vault lives in.
    pub fn dir(&self) -> &std::path::Path {
        self.store.dir()
    }

    /// Whether `password` is the one this vault was opened with.
    pub fn matches(&self, password: &[u8]) -> Result<bool> {
        Ok(crypto::derive_key(password, &self.salt)?.ct_eq(&self.key))
    }

    pub fn data(&self) -> &VaultData {
        &self.data
    }

    pub fn data_mut(&mut self) -> &mut VaultData {
        &mut self.data
    }

    /// Generation of the last commit.
    pub fn generation(&self) -> u64 {
        self.generation
    }

    /// `true` if opening had to fall back to a surviving slot.
    pub fn recovered(&self) -> bool {
        self.recovered
    }

    /// `Some(old_version)` if unlocking migrated the schema.
    pub fn migrated_from(&self) -> Option<u32> {
        self.migrated_from
    }

    pub fn key_is_locked(&self) -> bool {
        self.key.is_locked()
    }

    /// Encrypt and atomically persist the current data.
    pub fn save(&mut self) -> Result<u64> {
        let plain = Zeroizing::new(self.data.to_bytes()?);
        let sealed = crypto::seal_with_key(&self.key, &self.salt, &plain)?;
        self.generation = self.store.commit(&sealed)?;
        self.recovered = false;
        self.snapshot(&sealed);
        Ok(self.generation)
    }

    /// Keep a snapshot if the newest one is old enough. A failure here must not fail
    /// what the user was doing: the vault itself is already safe.
    fn snapshot(&mut self, sealed: &[u8]) {
        let now = now_ms();
        if now.saturating_sub(self.backed_up_ms) >= backups::GAP_MS && backups::keep(self.store.dir(), sealed, now).is_ok() {
            self.backed_up_ms = now;
        }
    }

    /// `Some(moment)` if unlocking had to restore a snapshot.
    pub fn restored_from(&self) -> Option<u64> {
        self.restored_from
    }

    /// Drop every older copy (after something was meant to be gone for good) and keep
    /// one of what is there now.
    pub fn forget_older_copies(&mut self) -> Result<()> {
        backups::forget(self.store.dir());
        self.backed_up_ms = 0;
        self.save()?;
        Ok(())
    }

    /// Re-key the vault: new random salt, new key, immediate save.
    pub fn change_password(&mut self, new_password: &[u8]) -> Result<()> {
        let salt = crypto::generate_salt()?;
        let key = crypto::derive_key(new_password, &salt)?;
        // Do not discard the current key or snapshots before the replacement commits.
        let plain = Zeroizing::new(self.data.to_bytes()?);
        let sealed = crypto::seal_with_key(&key, &salt, &plain)?;
        self.generation = self.store.rekey(&sealed)?;
        self.salt = salt;
        self.key = key;
        self.recovered = false;
        backups::forget(self.store.dir());
        self.backed_up_ms = 0;
        self.snapshot(&sealed);
        Ok(())
    }
}

impl std::fmt::Debug for Vault {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Vault")
            .field("generation", &self.generation)
            .field("schema", &self.data.schema_version)
            .finish_non_exhaustive()
    }
}

#[cfg(test)]
mod device_tests;

#[cfg(test)]
mod vault_tests {
    use super::*;
    use storage::{SLOT_A_FILE, SLOT_B_FILE};
    use tempfile::tempdir;

    #[test]
    fn create_save_unlock_round_trip() {
        let d = tempdir().unwrap();
        assert!(!Vault::exists(d.path()));
        let mut v = Vault::create(d.path(), b"parola").unwrap();
        assert_eq!(v.generation(), 1);
        v.data_mut().bookmarks.push(migrator::Bookmark {
            id: "x".into(),
            title: "KUZGUN".into(),
            url: "https://kuzgun.example/".into(),
            created_ms: 1,
            folder: String::new(),
            updated_ms: 1,
            note: String::new(),
            cover: String::new(),
        });
        v.data_mut().settings.auto_update = false;
        assert_eq!(v.save().unwrap(), 2);
        drop(v);

        assert!(Vault::exists(d.path()));
        let v = Vault::unlock(d.path(), b"parola").unwrap();
        assert_eq!(v.data().bookmarks[0].title, "KUZGUN");
        assert!(!v.data().settings.auto_update);
        assert!(!v.recovered());
        assert!(v.migrated_from().is_none());
    }

    #[test]
    fn vault_files_contain_no_plaintext() {
        let d = tempdir().unwrap();
        let mut v = Vault::create(d.path(), b"parola").unwrap();
        v.data_mut().bookmarks.push(migrator::Bookmark {
            id: "i".into(),
            title: "SUPER-SECRET-TITLE".into(),
            url: "https://secret.example/".into(),
            created_ms: 0,
            folder: String::new(),
            updated_ms: 0,
            note: String::new(),
            cover: String::new(),
        });
        v.save().unwrap();
        for f in [SLOT_A_FILE, SLOT_B_FILE] {
            let bytes = std::fs::read(d.path().join(f)).unwrap();
            let hay = String::from_utf8_lossy(&bytes);
            assert!(!hay.contains("SUPER-SECRET-TITLE") && !hay.contains("secret.example"));
        }
    }

    #[test]
    fn wrong_password_empty_password_and_missing_vault() {
        let d = tempdir().unwrap();
        assert!(matches!(Vault::unlock(d.path(), b"x"), Err(Error::NoVault)));
        assert!(matches!(Vault::create(d.path(), b""), Err(Error::EmptyPassword)));
        assert!(!Vault::exists(d.path()), "failed create leaves nothing behind");
        Vault::create(d.path(), b"right").unwrap();
        assert!(matches!(Vault::unlock(d.path(), b"wrong"), Err(Error::Decrypt)));
        assert!(matches!(Vault::unlock(d.path(), b""), Err(Error::EmptyPassword)));
        assert!(matches!(Vault::create(d.path(), b"right"), Err(Error::AlreadyExists)));
    }

    #[test]
    fn change_password_rekeys_the_vault() {
        let d = tempdir().unwrap();
        let mut v = Vault::create(d.path(), b"old").unwrap();
        v.change_password(b"new").unwrap();
        drop(v);
        assert!(matches!(Vault::unlock(d.path(), b"old"), Err(Error::Decrypt)));
        assert!(Vault::unlock(d.path(), b"new").is_ok());
    }

    #[test]
    fn corrupt_slot_is_recovered_and_healed_on_unlock() {
        let d = tempdir().unwrap();
        let mut v = Vault::create(d.path(), b"pw").unwrap();
        v.data_mut().filter_serial = 42;
        v.save().unwrap();
        drop(v);
        std::fs::write(d.path().join(SLOT_A_FILE), b"garbage").unwrap();

        let v = Vault::unlock(d.path(), b"pw").unwrap();
        assert_eq!(v.data().filter_serial, 42);
        assert_eq!(v.generation(), 3, "unlock re-committed to heal the slot");
        assert!(!v.recovered());
        let store = VaultStore::open(d.path()).unwrap();
        assert!(store.status().iter().all(|(_, s)| matches!(s, storage::SlotStatus::Valid { .. })));
    }

    #[test]
    fn both_slots_destroyed_is_a_typed_error() {
        let d = tempdir().unwrap();
        Vault::create(d.path(), b"pw").unwrap();
        std::fs::write(d.path().join(SLOT_A_FILE), b"").unwrap();
        std::fs::write(d.path().join(SLOT_B_FILE), b"x").unwrap();
        assert!(matches!(Vault::unlock(d.path(), b"pw"), Err(Error::Corrupted(_))));
    }

    fn write_raw_vault(dir: &Path, password: &[u8], json: &str) -> Vec<u8> {
        let sealed = crypto::seal(password, json.as_bytes()).unwrap();
        VaultStore::open(dir).unwrap().commit(&sealed).unwrap();
        sealed
    }

    #[test]
    fn v1_vault_is_migrated_backed_up_and_saved_as_current() {
        let d = tempdir().unwrap();
        let sealed = write_raw_vault(
            d.path(),
            b"pw",
            r##"{"schema_version":1,"theme_accent":"#abcdef","bookmarks":[{"title":"A","url":"https://a.example/"}]}"##,
        );
        let v = Vault::unlock(d.path(), b"pw").unwrap();
        assert_eq!(v.migrated_from(), Some(1));
        assert_eq!(v.data().schema_version, CURRENT_SCHEMA);
        assert_eq!(v.data().theme.accent, "#abcdef");
        assert_eq!(v.data().bookmarks.len(), 1);
        let backup = std::fs::read(d.path().join("vault_pre_migration_v1.bin")).unwrap();
        assert_eq!(backup, sealed);
        drop(v);

        let again = Vault::unlock(d.path(), b"pw").unwrap();
        assert!(again.migrated_from().is_none(), "already current on disk");
        assert_eq!(again.data().bookmarks[0].url, "https://a.example/");
    }

    #[test]
    fn going_back_hands_the_older_program_the_vault_it_last_saw() {
        let d = tempdir().unwrap();
        let sealed = write_raw_vault(d.path(), b"pw", r#"{"schema_version":6}"#);
        drop(Vault::unlock(d.path(), b"pw").unwrap());
        assert!(rollback::prepare(d.path(), 6, CURRENT_SCHEMA).unwrap());
        // Byte for byte what the older program saved, in the newest slot.
        assert_eq!(VaultStore::open(d.path()).unwrap().load().unwrap().unwrap().payload, sealed);
    }

    #[test]
    fn newer_schema_is_refused_and_left_untouched() {
        let d = tempdir().unwrap();
        let newer = CURRENT_SCHEMA + 1;
        write_raw_vault(d.path(), b"pw", &format!(r#"{{"schema_version":{newer}}}"#));
        let before = std::fs::read(d.path().join(SLOT_A_FILE)).unwrap();
        assert!(matches!(Vault::unlock(d.path(), b"pw"), Err(Error::UnsupportedVersion(v)) if v == newer));
        assert_eq!(std::fs::read(d.path().join(SLOT_A_FILE)).unwrap(), before);
    }

    #[test]
    fn non_json_payload_is_an_error_not_a_panic() {
        let d = tempdir().unwrap();
        write_raw_vault(d.path(), b"pw", "this is not json");
        assert!(matches!(Vault::unlock(d.path(), b"pw"), Err(Error::Json(_))));
    }

    #[test]
    fn debug_output_hides_secrets() {
        let d = tempdir().unwrap();
        let v = Vault::create(d.path(), b"hunter2hunter2").unwrap();
        let s = format!("{v:?}");
        assert!(!s.contains("hunter2") && !s.contains("key"));
    }
}
