//! Commands for the vault, settings, bookmarks, history and the session.

use super::*;

#[derive(Serialize)]
pub(super) struct AppInfo {
    pub(super) name: &'static str,
    pub(super) version: &'static str,
    pub(super) portable: bool,
    pub(super) data_dir: String,
    pub(super) target: String,
    pub(super) vault_exists: bool,
    /// A temporary session apart from the vault.
    pub(super) guest: bool,
    pub(super) unlocked: bool,
    /// Interface language code.
    pub(super) lang: &'static str,
}

#[tauri::command]
pub(crate) fn app_info(state: State<'_, AppState>) -> AppInfo {
    AppInfo {
        name: "KUZGUN",
        version: env!("CARGO_PKG_VERSION"),
        portable: !crate::updates::center::installs_itself(&state),
        data_dir: state.data_dir.display().to_string(),
        target: core_vault::updater::current_target(),
        vault_exists: Vault::exists(state.vault_dir()),
        guest: state.guest,
        unlocked: state.vault.lock().is_some(),
        lang: core_vault::lang::current(),
    }
}

/// Kept outside the vault so the first-run and lock screens use it too.
pub(super) const LANGUAGE_FILE: &str = "language.txt";

#[tauri::command]
pub(crate) fn lang_set(app: AppHandle, state: State<'_, AppState>, lang: String) -> CmdResult<()> {
    if !core_vault::lang::set(&lang) {
        return Err(CmdError::new("invalid_input", "unknown language"));
    }
    crate::tray::relabel(&app);
    std::fs::write(state.data_dir.join(LANGUAGE_FILE), lang).map_err(CmdError::internal)
}

#[tauri::command]
pub(crate) fn vault_exists(state: State<'_, AppState>) -> bool {
    Vault::exists(state.vault_dir())
}

// Serialize expensive opens and rekeys without blocking a lock request.
struct Transition<'a>(&'a AtomicBool);

impl<'a> Transition<'a> {
    fn begin(state: &'a AppState) -> CmdResult<Self> {
        state.transitioning.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .map_err(|_| CmdError::new("busy", "vault operation in progress"))?;
        Ok(Self(&state.transitioning))
    }
}

impl Drop for Transition<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

pub(super) async fn open_vault<F>(app: &AppHandle, state: &AppState, op: F) -> CmdResult<VaultView>
where
    F: FnOnce(PathBuf) -> Result<Vault, CoreError> + Send + 'static,
{
    let epoch = state.vault_epoch.load(Ordering::SeqCst);
    let _transition = Transition::begin(state)?;
    if state.vault.lock().is_some() {
        return Err(CmdError::new("already_open", "vault already open"));
    }
    let dir = state.vault_dir();
    // Argon2id takes a few hundred ms: keep it off the IPC thread.
    let mut vault = tauri::async_runtime::spawn_blocking(move || op(dir))
        .await
        .map_err(CmdError::internal)??;
    if state.vault_epoch.load(Ordering::SeqCst) != epoch { return Err(CmdError::locked()); }
    if vault.data().hardware_seed == 0 {
        vault.data_mut().hardware_seed = core_vault::identity::random_seed()?;
        vault.save()?;
    }
    tools::watch_games(app, state, vault.data().settings.game_mode_auto);
    crate::launcher::apply(app, &vault.data().settings);
    state.filter_serial.fetch_max(vault.data().filter_serial, Ordering::SeqCst);
    state.mirror_settings(&vault.data().settings);
    state.shield.set_exceptions(vault.data().shield_exceptions.iter().cloned());
    state.shield.set_blocked_hosts(vault.data().blocked_hosts.clone());
    #[cfg(windows)]
    if vault.data().settings.zoom_memory {
        crate::webview2::know_sizes(vault.data().sites.iter().filter(|s| s.zoom != 0).map(|s| (s.host.clone(), s.zoom)));
    }
    let out = view(&vault);
    {
        let mut slot = state.vault.lock();
        if state.vault_epoch.load(Ordering::SeqCst) != epoch { return Err(CmdError::locked()); }
        let decoy = vault.dir() == state.decoy_dir();
        state.decoy_session.store(decoy, Ordering::SeqCst);
        state.downloads.belong_to(decoy);
        *slot = Some(vault);
    }
    watcher::refresh(app, state);
    research::refresh(app, state);
    crate::autolock::rearm(app);
    crate::holding::after_open(app, state);
    Ok(out)
}

#[tauri::command]
pub(crate) async fn vault_create(app: AppHandle, state: State<'_, AppState>, password: String) -> CmdResult<VaultView> {
    let pw = SecureBytes::from_string(password);
    open_vault(&app, &state, move |dir| Vault::create(dir, pw.expose())).await
}

#[tauri::command]
pub(crate) async fn vault_unlock(app: AppHandle, state: State<'_, AppState>, password: String) -> CmdResult<VaultView> {
    let pw = SecureBytes::from_string(password);
    // A waiting fingerprint request must not answer after the password has.
    crate::hello::superseded();
    let decoy = state.decoy_dir();
    let out = open_vault(&app, &state, move |dir| match Vault::unlock(dir, pw.expose()) {
        Err(CoreError::Decrypt) if Vault::exists(&decoy) => {
            Vault::unlock(decoy, pw.expose())
        }
        other => other,
    })
    .await?;
    crate::autolock::after_unlock(&state, true);
    crate::usage::settle(&state);
    if !state.decoy_session.load(Ordering::SeqCst) {
        let dir = state.vault_dir();
        tauri::async_runtime::spawn_blocking(move || crate::hello::forget_unusable(&dir)).await.map_err(CmdError::internal)?;
    }
    // Only now is it known which profiles this vault may touch.
    shred::wipe_all(&app, &state).await;
    Ok(out)
}

#[tauri::command]
pub(crate) fn vault_lock(app: AppHandle, state: State<'_, AppState>) {
    if state.guest {
        // Nobody could open it again: the session ends here.
        *state.vault.lock() = None;
        return app.exit(0);
    }
    // Dropping the Vault zeroizes and unlocks its key.
    state.vault_epoch.fetch_add(1, Ordering::SeqCst);
    crate::hello::superseded();
    crate::autolock::stop();
    crate::holding::at_lock(&app, &state);
    state.keep_blocked_count();
    state.watch.stop();
    state.research.stop();
    {
        let mut slot = state.vault.lock();
        *slot = None;
        state.decoy_session.store(false, Ordering::SeqCst);
        crate::autolock::forget(&state.vault_dir());
    }
    #[cfg(windows)]
    {
        crate::panes::end_session(&app);
        crate::webview2::forget_sizes();
    }
    crate::window::take_media_intent(false);
    // It says "off" while locked: nothing about the reports shows.
    tray::relabel(&app);
    crate::launcher::close(&app);
    crate::popup::end(&app);
    crate::small::close(&app);
    *state.capture.lock() = None;
    *state.pending_login.lock() = None;
    state.copied.wipe_apart();
    pairing::stop_host(&state);
    crate::model_hub::stop();
    crate::mesh::stop();
    phone::stop();
    extensions::close_popup(&app);
    state.pulse.set_manual(false);
    tools::watch_games(&app, &state, false);
    // The site list is vault data too.
    state.shield.set_exceptions(Vec::new());
    state.shield.set_blocked_hosts(Vec::new());
    wall::forget(None);
    passkeys::disarm(&app);
    site_control::forget(&state);
    moving::forget();
    crate::last_run::end(&state.data_dir);
    recall::close();
    state.panes.guards.forget();
    state.panes.guards.set_focus(None);
    state.forms.clear();
    crate::shortcuts::choose(&Default::default());
    media::forget();
    state.panes.guards.set(true, true);
    state.panes.guards.set_public_shield(true);
    state.panes.guards.set_rules(Vec::new());
}

/// Copies the whole vault view, which a big vault makes long enough to freeze the windows: off the main thread.
#[tauri::command]
pub(crate) async fn vault_snapshot(app: AppHandle) -> Option<VaultView> {
    tauri::async_runtime::spawn_blocking(move || app.state::<AppState>().vault.lock().as_ref().map(view)).await.ok().flatten()
}

#[tauri::command]
pub(crate) async fn vault_change_password(state: State<'_, AppState>, new_password: String) -> CmdResult<VaultView> {
    let standard = state.with_vault(|v| Ok(crate::usage::is_standard(v.dir())))?;
    rekey(&state, SecureBytes::from_string(new_password), standard).await
}

/// Give the vault a new password and with it a new key. With `standard` this computer goes on
/// opening it by itself; otherwise nothing but the password does.
pub(crate) async fn rekey(state: &AppState, pw: SecureBytes, standard: bool) -> CmdResult<VaultView> {
    crate::hello::superseded();
    let epoch = state.vault_epoch.load(Ordering::SeqCst);
    let _transition = Transition::begin(state)?;
    // Take the vault out so the slow KDF does not hold the state lock.
    let mut vault = state.vault.lock().take().ok_or_else(CmdError::locked)?;
    let (vault, res) = tauri::async_runtime::spawn_blocking(move || {
        let r = vault.change_password(pw.expose());
        (vault, r)
    })
    .await
    .map_err(CmdError::internal)?;
    let out = view(&vault);
    if res.is_ok() {
        crate::shares::forget_password_copies(vault.dir());
        if standard {
            // Without it the vault is still safe and asks for the new password.
            let _ = crate::usage::follow(&vault);
        }
    }
    {
        let mut slot = state.vault.lock();
        if state.vault_epoch.load(Ordering::SeqCst) != epoch { return Err(CmdError::locked()); }
        *slot = Some(vault);
    }
    res?;
    Ok(out)
}

/// Run vault work on a thread of its own. A command that is not `async` runs on the main thread,
/// which draws every window and runs every page: a vault save there holds all of them still.
pub(crate) async fn off_main<T: Send + 'static>(app: &AppHandle, work: impl FnOnce(&AppState) -> CmdResult<T> + Send + 'static) -> CmdResult<T> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<AppState>())).await.map_err(CmdError::internal)?
}

#[tauri::command]
pub(crate) async fn vault_update_settings(app: AppHandle, state: State<'_, AppState>, settings: Settings) -> CmdResult<VaultView> {
    let settings = settings.validated()?;
    let saved = settings.clone();
    let out = off_main(&app, move |state| {
        let out = state.with_vault(|v| {
            library::apply_settings(v.data_mut(), saved.clone(), now_ms());
            v.save()?;
            Ok(view(v))
        })?;
        // Marker files and the download limit are written here too: they are disk work as well.
        state.mirror_settings(&saved);
        Ok(out)
    })
    .await?;
    crate::launcher::apply(&app, &settings);
    #[cfg(windows)]
    let _ = app.run_on_main_thread(crate::webview2::reset_throttles);
    tools::watch_games(&app, &state, settings.game_mode_auto);
    tools::pulse_changed(&app);
    crate::autolock::rearm(&app);
    crate::autolock::after_unlock(&state, false);
    Ok(out)
}

#[tauri::command]
pub(crate) async fn vault_update_theme(app: AppHandle, theme: Theme) -> CmdResult<VaultView> {
    let theme = theme.validated()?;
    crate::identity::still(theme.motion == core_vault::migrator::Motion::Off);
    off_main(&app, move |state| {
        state.with_vault(|v| {
            library::apply_theme(v.data_mut(), theme, now_ms());
            v.save()?;
            Ok(view(v))
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn vault_set_ghost_decoy(app: AppHandle, decoy: DecoyKind) -> CmdResult<VaultView> {
    off_main(&app, move |state| {
        state.with_vault(|v| {
            let mut settings = v.data().settings.clone();
            settings.ghost_decoy = decoy;
            library::apply_settings(v.data_mut(), settings, now_ms());
            v.save()?;
            Ok(view(v))
        })
    })
    .await
}

// ───────────────────────────── library: bookmarks, history, session ─────────────────────────────
// `async` keeps the fsync of a vault write off the UI thread.

#[tauri::command]
pub(crate) async fn vault_add_bookmark(
    state: State<'_, AppState>,
    title: String,
    url: String,
    folder: Option<String>,
) -> CmdResult<VaultView> {
    let folder = folder.unwrap_or_default();
    Ok(state.edit(|d| library::add_bookmark(d, &title, &url, &folder, now_ms()))?.1)
}

#[tauri::command]
pub(crate) async fn vault_update_bookmark(
    state: State<'_, AppState>,
    id: String,
    title: String,
    url: String,
    folder: String,
) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::update_bookmark(d, &id, &title, &url, &folder, now_ms()))?.1)
}

#[tauri::command]
pub(crate) async fn vault_remove_bookmark(state: State<'_, AppState>, id: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::remove_bookmark(d, &id, now_ms());
            Ok(())
        })?
        .1)
}

#[tauri::command]
pub(crate) async fn vault_create_folder(state: State<'_, AppState>, name: String) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::create_folder(d, &name, now_ms()))?.1)
}

#[tauri::command]
pub(crate) async fn vault_rename_folder(state: State<'_, AppState>, from: String, to: String) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::rename_folder(d, &from, &to, now_ms()))?.1)
}

#[tauri::command]
pub(crate) async fn vault_remove_folder(state: State<'_, AppState>, name: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::remove_folder(d, &name, now_ms());
            Ok(())
        })?
        .1)
}

/// Returns only the touched entry: this runs on every page load.
#[tauri::command]
pub(crate) async fn history_record(app: AppHandle, url: String, title: String) -> CmdResult<Option<HistoryEntry>> {
    off_main(&app, move |state| {
        state.with_vault(|v| {
            let entry = library::record_visit(v.data_mut(), &url, &title, now_ms());
            if entry.is_some() {
                v.save()?;
            }
            Ok(entry)
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn history_remove(state: State<'_, AppState>, url: String) -> CmdResult<VaultView> {
    recall::forget(&state, &url);
    state.erase(|d| library::remove_history(d, &url))
}

#[tauri::command]
pub(crate) async fn history_clear(state: State<'_, AppState>) -> CmdResult<VaultView> {
    recall::forget_all(&state);
    state.erase(|d| {
        d.history.clear();
        core_vault::capsules::forget_automatic(d);
        d.seen.clear();
        d.addons.prices.clear();
        d.addons.read.clear();
    })
}

#[tauri::command]
pub(crate) async fn session_save(app: AppHandle, state: State<'_, AppState>, tabs: Vec<SessionTab>) -> CmdResult<()> {
    let blocked = state.take_blocked();
    off_main(&app, move |state| {
        // The first save of a run replaces the session of the last one: keep that first.
        let first = crate::capsules::first_save(state);
        state.edit(|d| {
            if first {
                core_vault::capsules::keep_last(d, now_ms());
            }
            library::set_session(d, tabs);
            library::count_blocked(d, today(), blocked);
            Ok(())
        })?;
        Ok(())
    })
    .await
}

#[tauri::command]
pub(crate) async fn vault_describe_bookmark(
    state: State<'_, AppState>,
    id: String,
    note: String,
    cover: String,
) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::describe_bookmark(d, &id, &note, &cover, now_ms()))?.1)
}

#[tauri::command]
pub(crate) async fn dock_add(state: State<'_, AppState>, title: String, url: String) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::dock_add(d, &title, &url))?.1)
}

#[tauri::command]
pub(crate) async fn dock_remove(state: State<'_, AppState>, url: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::dock_remove(d, &url);
            Ok(())
        })?
        .1)
}

#[derive(Serialize)]
pub(super) struct PrivacySummary {
    pub(super) today: u64,
    pub(super) week: u64,
}

/// Requests blocked today and in the last seven days, counted on this computer only.
#[tauri::command]
pub(crate) async fn privacy_summary(state: State<'_, AppState>) -> CmdResult<PrivacySummary> {
    let pending = unwritten(state.shield.stats().blocked_total, state.counted.load(Ordering::SeqCst));
    state.with_vault(|v| {
        let since = |day| library::blocked_since(v.data(), day) + pending;
        Ok(PrivacySummary { today: since(today()), week: since(today().saturating_sub(6)) })
    })
}

pub(super) fn today() -> u32 {
    (now_ms() / 86_400_000) as u32
}

/// What the running total has gained since `written`; a smaller total means the
/// shield started counting again (the session was cleared).
pub(super) fn unwritten(total: u64, written: u64) -> u64 {
    if total >= written {
        total - written
    } else {
        total
    }
}
