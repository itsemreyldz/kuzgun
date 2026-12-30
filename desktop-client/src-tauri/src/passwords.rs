//! Password manager commands.
//!
//! Secrets leave the core only when the user asks for one entry: to look at it,
//! to copy it (done here, so it does not pass through the UI) or to fill it into
//! the page of the matching origin. Pages cannot start any of this: they have no
//! IPC, and none of the `kuzgun-cmd://` messages is about passwords.

use crate::{clipboard::{self, Trouble}, now_ms, panes, tools, AppState, CmdError, CmdResult};
use core_vault::{
    crypto::blake3_hash,
    page_scripts,
    passwords::{self, CredentialInput, CredentialMeta, GeneratorOptions},
};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::{sync::Arc, time::Duration};
use tauri::{AppHandle, State};
use zeroize::{Zeroize, Zeroizing};

/// How long a copied secret stays on the clipboard, from the setting (0 = never taken off).
fn clear_after(setting: u32) -> u32 {
    // Test builds shorten the 30 s choice.
    #[cfg(feature = "e2e")]
    if setting == 30 {
        if let Some(seconds) = std::env::var("KUZGUN_E2E_CLIPBOARD_SECONDS").ok().and_then(|v| v.parse().ok()) {
            return seconds;
        }
    }
    setting
}

/// The open vault's choice of how long a copied secret stays.
pub(crate) fn clipboard_setting(state: &AppState) -> CmdResult<u32> {
    state.with_vault(|v| Ok(v.data().settings.clipboard_clear_secs))
}

#[derive(Default)]
struct Last {
    /// Which copy it was: a newer one has a timer of its own.
    number: u64,
    ours: Option<[u8; 32]>,
    /// On its way to the clipboard: a lock at that moment has to know of it too.
    coming: Option<[u8; 32]>,
}

/// The secret we last put on the clipboard, as a hash.
#[derive(Default)]
pub struct CopiedSecret(Mutex<Last>);

/// A clipboard held by another program when a secret's time is up is asked again this often.
const TAKE_OFF_TRIES: u32 = 30;
const TAKE_OFF_PAUSE: Duration = Duration::from_secs(2);

impl CopiedSecret {
    fn remember(&self, text: &str) -> u64 {
        let mut last = self.0.lock();
        *last = Last { number: last.number + 1, ours: Some(blake3_hash(text.as_bytes())), coming: None };
        last.number
    }

    /// What to take off the clipboard now, for copy `number` or for any (`None`: lock and exit).
    /// Something the user copied since is none of these and is left alone.
    /// It stays ours until it is `gone`: closing KUZGUN right after a lock has to find it again.
    fn due(&self, number: Option<u64>) -> (u64, Vec<[u8; 32]>) {
        let last = self.0.lock();
        let ours = match number {
            Some(n) if n != last.number => Vec::new(),
            Some(_) => last.ours.into_iter().collect(),
            None => [last.ours, last.coming].into_iter().flatten().collect(),
        };
        (last.number, ours)
    }

    fn gone(&self, number: u64) {
        let mut last = self.0.lock();
        if last.number == number {
            last.ours = None;
        }
    }

    /// False if another program held the clipboard and the secret may still be there.
    fn wipe_if_due(&self, number: Option<u64>) -> bool {
        let (number, ours) = self.due(number);
        let done = ours.is_empty() || clipboard::take_off(ours);
        if done {
            self.gone(number);
        }
        done
    }

    /// Exit: do not leave a secret behind. Waits, for nothing runs afterwards.
    pub fn wipe(&self) {
        clipboard::drop_waiting();
        self.wipe_if_due(None);
    }

    /// Lock: the same, but the window does not stand still while another program holds the clipboard.
    pub fn wipe_apart(self: &Arc<Self>) {
        clipboard::drop_waiting();
        self.apart(clipboard::take_off, TAKE_OFF_PAUSE);
    }

    fn apart(self: &Arc<Self>, take_off: impl Fn(Vec<[u8; 32]>) -> bool + Send + 'static, pause: Duration) {
        // Asked for now: a secret copied after the vault is open again is not this lock's.
        let (number, ours) = self.due(None);
        if ours.is_empty() {
            return;
        }
        let me = self.clone();
        std::thread::spawn(move || {
            for _ in 0..TAKE_OFF_TRIES {
                if take_off(ours.clone()) {
                    return me.gone(number);
                }
                std::thread::sleep(pause);
            }
        });
    }

    /// Put `text` on the clipboard and schedule its removal after `setting` seconds
    /// (0: the user chose never; it stays, also at lock and exit).
    pub fn copy(self: &Arc<Self>, text: &str, setting: u32) -> CmdResult<u32> {
        if clear_after(setting) > 0 {
            self.0.lock().coming = Some(blake3_hash(text.as_bytes()));
        }
        let put = clipboard::set_secret(text);
        if matches!(put, Ok(()) | Err(Trouble::Unsure)) {
            let seconds = self.schedule(text, setting);
            put?;
            return Ok(seconds);
        }
        self.0.lock().coming = None;
        put?;
        Ok(0)
    }

    /// The part after the clipboard has it: one timer per copy, none for "never".
    fn schedule(self: &Arc<Self>, text: &str, setting: u32) -> u32 {
        let seconds = clear_after(setting);
        if seconds == 0 {
            // Not ours to take off any more: an older copy's timer must not do it either.
            self.forget();
            return 0;
        }
        let number = self.remember(text);
        let me = self.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(seconds.into()));
            for _ in 0..TAKE_OFF_TRIES {
                if me.wipe_if_due(Some(number)) {
                    break;
                }
                std::thread::sleep(TAKE_OFF_PAUSE);
            }
        });
        seconds
    }

    fn forget(&self) {
        let mut last = self.0.lock();
        *last = Last { number: last.number + 1, ..Last::default() };
    }
}

/// Copy a secret of the open vault, away from the threads that answer the interface.
pub(crate) async fn copy_apart(state: &AppState, text: Zeroizing<String>) -> CmdResult<u32> {
    let (copied, setting) = (state.copied.clone(), clipboard_setting(state)?);
    clipboard::apart(move || copied.copy(&text, setting)).await
}

#[tauri::command]
pub async fn passwords_list(state: State<'_, AppState>, query: String) -> CmdResult<Vec<CredentialMeta>> {
    state.with_vault(|v| Ok(passwords::list(v.data(), &query)))
}

#[tauri::command]
pub async fn passwords_for_url(state: State<'_, AppState>, url: String) -> CmdResult<Vec<CredentialMeta>> {
    state.with_vault(|v| Ok(passwords::for_url(v.data(), &url)))
}

#[tauri::command]
pub async fn passwords_add(state: State<'_, AppState>, input: CredentialInput) -> CmdResult<String> {
    Ok(state.edit(|d| passwords::add(d, input, now_ms()))?.0)
}

#[tauri::command]
pub async fn passwords_update(state: State<'_, AppState>, id: String, input: CredentialInput) -> CmdResult<()> {
    state.edit(|d| passwords::update(d, &id, input, now_ms()))?;
    Ok(())
}

#[tauri::command]
pub async fn passwords_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.edit(|d| {
        passwords::remove(d, &id, now_ms());
        Ok(())
    })?;
    Ok(())
}

#[derive(Serialize)]
pub struct Revealed {
    password: String,
    totp_secret: Option<String>,
    notes: String,
}

/// The copy made for the interface is wiped once it has been sent.
impl Drop for Revealed {
    fn drop(&mut self) {
        self.password.zeroize();
        self.totp_secret.zeroize();
        self.notes.zeroize();
    }
}

/// The secrets of one entry, for showing or editing it.
#[tauri::command]
pub async fn passwords_reveal(state: State<'_, AppState>, id: String) -> CmdResult<Revealed> {
    state.with_vault(|v| {
        let entry = passwords::find(v.data(), &id)?;
        Ok(Revealed { password: entry.password.clone(), totp_secret: entry.totp_secret.clone(), notes: entry.notes.clone() })
    })
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Field {
    Username,
    Password,
    Totp,
}

#[derive(Serialize)]
pub struct Copied {
    clears_in: u32,
    /// For one-time codes: how long the code stays valid.
    valid_for: Option<u32>,
}

#[tauri::command]
pub async fn passwords_copy(state: State<'_, AppState>, id: String, field: Field) -> CmdResult<Copied> {
    let (text, valid_for) = state.with_vault(|v| {
        let entry = passwords::find(v.data(), &id)?;
        Ok(match field {
            Field::Username => (Zeroizing::new(entry.username.clone()), None),
            Field::Password => (Zeroizing::new(entry.password.clone()), None),
            Field::Totp => {
                let secret = entry.totp_secret.as_deref().ok_or_else(|| CmdError::new("not_found", "no one-time code"))?;
                let code = passwords::totp_code(secret, now_ms() / 1000)?;
                (Zeroizing::new(code.code), Some(code.seconds_left))
            }
        })
    })?;
    Ok(Copied { clears_in: copy_apart(&state, text).await?, valid_for })
}

/// Copy a freshly generated password; it is cleared like a saved one.
#[tauri::command]
pub async fn passwords_copy_text(state: State<'_, AppState>, text: String) -> CmdResult<u32> {
    if text.chars().count() > passwords::MAX_LENGTH {
        return Err(CmdError::new("invalid_input", "text too long"));
    }
    copy_apart(&state, Zeroizing::new(text)).await
}

#[tauri::command]
pub fn passwords_generate(options: GeneratorOptions) -> CmdResult<String> {
    Ok(passwords::generate(&options)?.to_string())
}

// ───────────────────────────── the open page ─────────────────────────────

/// The origin the engine says the tab is on (never what the page claims).
pub(crate) fn page_origin(app: &AppHandle, pane: &str) -> CmdResult<(tauri::Webview, String)> {
    let wv = panes::webview(app, pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    let url = wv.url().map_err(CmdError::internal)?;
    let origin = passwords::origin_of(url.as_str()).ok_or_else(|| CmdError::new("not_found", "not a web page"))?;
    Ok((wv, origin))
}

/// "Doldur": only the saved origin ever receives the password.
#[tauri::command]
pub async fn passwords_fill(app: AppHandle, state: State<'_, AppState>, pane: String, id: String) -> CmdResult<String> {
    let (wv, origin) = page_origin(&app, &pane)?;
    let script = state.with_vault(|v| {
        let entry = passwords::find(v.data(), &id)?;
        if entry.origin != origin {
            return Err(CmdError::new("origin_mismatch", "this login belongs to another address"));
        }
        Ok(Zeroizing::new(page_scripts::login_fill(&entry.origin, &entry.username, &entry.password)))
    })?;
    let answer: String = serde_json::from_str(&tools::evaluate(&wv, script.to_string())?).unwrap_or_default();
    match answer.as_str() {
        "ok" | "user_only" => Ok(answer),
        "origin" => Err(CmdError::new("origin_mismatch", "the page changed")),
        _ => Err(CmdError::new("no_form", "no sign-in form on this page")),
    }
}

/// One click writes the current one-time code into the page's code box.
#[tauri::command]
pub async fn passwords_fill_code(app: AppHandle, state: State<'_, AppState>, pane: String, id: String) -> CmdResult<()> {
    let (wv, origin) = page_origin(&app, &pane)?;
    let script = state.with_vault(|v| {
        let entry = passwords::find(v.data(), &id)?;
        if entry.origin != origin {
            return Err(CmdError::new("origin_mismatch", "this login belongs to another address"));
        }
        let secret = entry.totp_secret.as_deref().ok_or_else(|| CmdError::new("not_found", "no one-time code"))?;
        let code = Zeroizing::new(passwords::totp_code(secret, now_ms() / 1000)?.code);
        Ok(Zeroizing::new(page_scripts::code_fill(&entry.origin, &code)))
    })?;
    let answer: String = serde_json::from_str(&tools::evaluate(&wv, script.to_string())?).unwrap_or_default();
    match answer.as_str() {
        "ok" => Ok(()),
        "origin" => Err(CmdError::new("origin_mismatch", "the page changed")),
        _ => Err(CmdError::new("no_code_box", "no code box on this page")),
    }
}

/// A login read from a page, waiting for the user to confirm. Never leaves Rust.
pub struct PendingLogin {
    origin: String,
    title: String,
    username: String,
    password: Zeroizing<String>,
}

#[derive(Serialize)]
pub struct CaptureOffer {
    origin: String,
    username: String,
    /// An entry for this user name exists and would get the new password.
    updates: Option<CredentialMeta>,
}

#[derive(Deserialize)]
struct Captured {
    username: String,
    password: String,
    title: String,
}

/// "Bu sayfadaki girişi kaydet": read the form and ask before storing anything.
#[tauri::command]
pub async fn passwords_capture(app: AppHandle, state: State<'_, AppState>, pane: String) -> CmdResult<CaptureOffer> {
    let (wv, origin) = page_origin(&app, &pane)?;
    let json = Zeroizing::new(tools::evaluate(&wv, page_scripts::login_capture())?);
    let found: Option<Captured> = serde_json::from_str(&json).ok().flatten();
    let found = found.ok_or_else(|| CmdError::new("no_form", "no typed password on this page"))?;
    let updates = state.with_vault(|v| {
        Ok(passwords::for_url(v.data(), &origin).into_iter().find(|m| m.username == found.username))
    })?;
    let offer = CaptureOffer { origin: origin.clone(), username: found.username.clone(), updates };
    *state.pending_login.lock() = Some(PendingLogin {
        origin,
        title: found.title.chars().take(200).collect(),
        username: found.username,
        password: Zeroizing::new(found.password),
    });
    Ok(offer)
}

#[tauri::command]
pub async fn passwords_capture_save(state: State<'_, AppState>) -> CmdResult<()> {
    let pending = state.pending_login.lock().take().ok_or_else(|| CmdError::new("not_found", "nothing to save"))?;
    state.edit(|d| {
        let existing = passwords::for_url(d, &pending.origin).into_iter().find(|m| m.username == pending.username);
        let mut input = CredentialInput {
            url: pending.origin.clone(),
            username: pending.username.clone(),
            password: pending.password.to_string(),
            ..Default::default()
        };
        match existing {
            // Keep the entry's name, note and one-time secret.
            Some(meta) => {
                let old = passwords::find(d, &meta.id)?;
                input.title = meta.title.clone();
                input.url = meta.url.clone();
                input.notes = old.notes.clone();
                input.totp_secret = old.totp_secret.clone();
                passwords::update(d, &meta.id, input, now_ms())
            }
            None => {
                input.title = pending.title.clone();
                passwords::add(d, input, now_ms()).map(|_| ())
            }
        }
    })?;
    Ok(())
}

#[tauri::command]
pub fn passwords_capture_discard(state: State<'_, AppState>) {
    *state.pending_login.lock() = None;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hashed(text: &str) -> Vec<[u8; 32]> {
        vec![blake3_hash(text.as_bytes())]
    }

    #[test]
    fn only_our_own_secret_is_looked_for() {
        let copied = CopiedSecret::default();
        let first = copied.remember("one");
        let second = copied.remember("two");
        assert!(copied.due(Some(first)).1.is_empty(), "the newer copy keeps its own time");
        assert_eq!(copied.due(Some(second)), (second, hashed("two")));
        copied.gone(second);
        assert!(copied.due(Some(second)).1.is_empty(), "once");
        let third = copied.remember("three");
        copied.gone(second);
        assert_eq!(copied.due(None), (third, hashed("three")), "lock and exit clear it, and what an older removal says changes nothing");
        copied.gone(third);
        assert!(copied.due(None).1.is_empty());
    }

    #[test]
    fn a_lock_does_not_wait_for_the_clipboard_and_an_exit_after_it_still_finds_the_secret() {
        let copied = Arc::new(CopiedSecret::default());
        copied.remember("secret");
        // Another program holds the clipboard: the first try fails, the second lasts until it is let go.
        let (let_go, held) = std::sync::mpsc::channel::<()>();
        let (asked, tries) = std::sync::mpsc::channel();
        let held = Mutex::new((held, 0));
        let take_off = move |ours: Vec<[u8; 32]>| {
            asked.send(ours).unwrap();
            let mut held = held.lock();
            held.1 += 1;
            held.1 > 1 && held.0.recv().is_ok()
        };
        copied.apart(take_off, Duration::ZERO);
        let wait = Duration::from_secs(10);
        assert_eq!(tries.recv_timeout(wait).unwrap(), hashed("secret"));
        assert_eq!(tries.recv_timeout(wait).unwrap(), hashed("secret"), "asked again");
        assert_eq!(copied.due(None).1, hashed("secret"), "an exit now takes it off itself");
        let_go.send(()).unwrap();
        assert!(tries.recv_timeout(wait).is_err(), "it is not asked for a third time");
        assert!(copied.due(None).1.is_empty());
    }

    #[test]
    fn a_secret_on_its_way_to_the_clipboard_is_taken_off_by_a_lock() {
        let copied = CopiedSecret::default();
        copied.remember("older");
        copied.0.lock().coming = Some(blake3_hash(b"on its way"));
        assert_eq!(copied.due(None).1, [hashed("older"), hashed("on its way")].concat());
    }

    #[test]
    fn never_means_never_taken_off_even_at_lock_and_exit() {
        let copied = Arc::new(CopiedSecret::default());
        assert_eq!(copied.schedule("secret", 0), 0);
        assert!(copied.due(None).1.is_empty(), "nothing is ours to clear");
        // An earlier timed copy is let go of too: its timer finds a newer state.
        let earlier = copied.remember("older");
        assert_eq!(copied.schedule("newer", 0), 0);
        assert!(copied.due(Some(earlier)).1.is_empty());
        assert!(copied.due(None).1.is_empty());
    }

    #[test]
    fn a_chosen_time_is_the_time_and_is_remembered_for_lock_and_exit() {
        let copied = Arc::new(CopiedSecret::default());
        assert_eq!(copied.schedule("secret", 7200), 7200);
        assert_eq!(copied.due(None).1, hashed("secret"), "lock and exit clear a timed copy");
        assert_eq!(clear_after(300), 300);
        assert_eq!(clear_after(0), 0);
    }
}
