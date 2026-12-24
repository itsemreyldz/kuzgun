//! Wiping the cookies and storage of the sites the user chose, and nobody else's:
//! when their last tab closes, and when the vault is opened.

use super::*;
use crate::panes;
use core_vault::privacy;
use std::sync::atomic::AtomicU32;

/// Cookies are left out on purpose: the engine would take the whole domain's
/// with them, so they are removed one by one instead.
const STORAGE: &str = "local_storage,indexeddb,cache_storage,service_workers,file_systems,websql,shared_storage,storage_buckets";

static ONE_AT_A_TIME: parking_lot::Mutex<()> = parking_lot::Mutex::new(());
static CLEANERS: AtomicU32 = AtomicU32::new(0);

#[derive(serde::Deserialize)]
struct Jar {
    cookies: Vec<Cookie>,
}

#[derive(serde::Deserialize)]
struct Cookie {
    name: String,
    domain: String,
    path: String,
}

/// Remove what the sites in `keys` keep in one profile. Blocks; not for the main thread.
pub(crate) fn wipe(app: &AppHandle, keys: &[String], container: &str, seen: &[String]) -> CmdResult<()> {
    let _one = ONE_AT_A_TIME.lock();
    let state = app.state::<AppState>();
    let cleaner = panes::cleaner(app, &state, container, CLEANERS.fetch_add(1, Ordering::SeqCst))?;
    let done = wipe_with(&cleaner, keys, seen);
    let _ = cleaner.close();
    done
}

/// How many cookies the site `key` has in the profile of this page.
pub(crate) fn cookies_of(wv: &tauri::Webview, key: &str) -> CmdResult<usize> {
    let jar: Jar = serde_json::from_str(&tools::devtools(wv, "Network.getAllCookies", "{}".into())?).map_err(CmdError::internal)?;
    Ok(jar.cookies.iter().filter(|c| privacy::cookie_belongs(&c.domain, key)).count())
}

fn wipe_with(wv: &tauri::Webview, keys: &[String], seen: &[String]) -> CmdResult<()> {
    let mut failed = None;
    let jar: Jar = serde_json::from_str(&tools::devtools(wv, "Network.getAllCookies", "{}".into())?).map_err(CmdError::internal)?;
    for key in keys {
        let mut hosts = Vec::new();
        for cookie in jar.cookies.iter().filter(|c| privacy::cookie_belongs(&c.domain, key)) {
            hosts.push(format!("https://{}/", cookie.domain.trim_start_matches('.')));
            let params = serde_json::json!({ "name": cookie.name, "domain": cookie.domain, "path": cookie.path });
            tools::devtools(wv, "Network.deleteCookies", params.to_string())?;
        }
        for origin in privacy::origins_of(key, seen.iter().chain(&hosts).map(String::as_str)) {
            let params = serde_json::json!({ "origin": origin, "storageTypes": STORAGE });
            // One origin the engine will not take must not spare the others.
            if let Err(e) = tools::devtools(wv, "Storage.clearDataForOrigin", params.to_string()) {
                failed.get_or_insert(e);
            }
        }
    }
    failed.map_or(Ok(()), Err)
}

/// Called as the vault is opened, before any page exists: whatever was left behind
/// (a crash, a tab that had moved on, quitting with tabs open) goes now.
pub(crate) async fn wipe_all(app: &AppHandle, state: &AppState) {
    let (keys, seen) = match state.vault.lock().as_ref() {
        Some(v) => (v.data().shred_sites.clone(), v.data().history.iter().map(|h| h.url.clone()).collect::<Vec<_>>()),
        None => return,
    };
    if keys.is_empty() {
        return;
    }
    let decoy = state.decoy_session.load(Ordering::SeqCst);
    let mut profiles = vec![String::new()];
    profiles.extend(containers::kept_all().into_iter().filter(|c| containers::folder(&state.data_dir, c, "", decoy).is_some_and(|f| f.exists())));
    let app = app.clone();
    // A wipe that fails must not keep the vault shut; it is tried again at the next opening.
    let _ = tauri::async_runtime::spawn_blocking(move || {
        for container in profiles {
            let _ = wipe(&app, &keys, &container, &seen);
        }
    })
    .await;
}

#[tauri::command]
pub(crate) async fn site_shred_set(state: State<'_, AppState>, url: String, on: bool) -> CmdResult<VaultView> {
    let (_, out) = state.edit(|d| privacy::set_shred(d, &url, on).map(|_| ()))?;
    Ok(out)
}

/// A tab closed: `visited` is where it had been, `open` what is still on screen
/// in the same profile.
#[tauri::command]
pub(crate) async fn site_shred(
    app: AppHandle,
    state: State<'_, AppState>,
    tab: String,
    visited: Vec<String>,
    open: Vec<String>,
    container: String,
) -> CmdResult<()> {
    if container == containers::TEMPORARY || !containers::known(&container) || visited.len() > 200 {
        return Ok(());
    }
    let keys = state.vault.lock().as_ref().map(|v| privacy::to_wipe(&v.data().shred_sites, &visited, &open)).unwrap_or_default();
    if keys.is_empty() {
        return Ok(());
    }
    // The page goes first, so that it cannot write anything back afterwards.
    panes::reset(&app, &state, Some(vec![tab]))?;
    tauri::async_runtime::spawn_blocking(move || wipe(&app, &keys, &container, &visited)).await.map_err(CmdError::internal)?
}
