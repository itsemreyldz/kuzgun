//! Keep WebView2's ordinary in-memory cookie jar alive across a gap between pages.
//! No visited document survives closing a tab. Never copy cookies into the shell.
use super::*;
use std::sync::atomic::Ordering;

const LABEL: &str = "normal-session";

pub(crate) fn release(app: &AppHandle) {
    if let Some(blank) = app.get_webview(LABEL) {
        let _ = blank.close();
    }
}

pub(super) fn closes_last_normal(
    entries: &HashMap<String, PaneEntry>,
    ops: &[Op],
    decoy: bool,
) -> bool {
    if decoy || entries.is_empty() || !ops.iter().any(|op| matches!(op, Op::Close { .. })) {
        return false;
    }
    let mut last = false;
    for (id, entry) in entries {
        if entry.private || !entry.container.is_empty() || !entry.tunnel.is_empty() {
            continue;
        }
        if !ops.iter().any(|op| matches!(op, Op::Close { id: closing } if closing == id)) {
            return false;
        }
        last = true;
    }
    last
}

pub(super) fn before_close(app: &AppHandle, state: &AppState) -> CmdResult<()> {
    let epoch = state.vault_epoch.load(Ordering::SeqCst);
    if state.vault.lock().is_none() || app.get_webview(LABEL).is_some() {
        return Ok(());
    }
    let window = app.get_window(MAIN_LABEL).ok_or_else(|| CmdError::new("not_found", "no window"))?;
    let url = Url::parse("about:blank").map_err(CmdError::internal)?;
    let builder = page_profile(WebviewBuilder::new(LABEL, WebviewUrl::External(url)), state)
        .focused(false)
        .on_navigation(|url| url.as_str() == "about:blank")
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny);
    let blank = window.add_child(builder, LogicalPosition::new(-2.0, -2.0), LogicalSize::new(1.0, 1.0))
        .map_err(CmdError::internal)?;
    if let Err(err) = blank.hide() {
        let _ = blank.close();
        return Err(CmdError::internal(err));
    }
    if state.vault_epoch.load(Ordering::SeqCst) != epoch || state.vault.lock().is_none() {
        let _ = blank.close();
    } else {
        hint_memory(&blank, true);
    }
    Ok(())
}
