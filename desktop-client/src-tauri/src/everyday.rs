//! Search in the page, print it, change its size: the commands behind the entries of “Bu sayfa”.

#[cfg(windows)]
use crate::{tools, webview2};
use crate::{CmdError, CmdResult};
use tauri::AppHandle;

#[cfg(windows)]
fn done(worked: bool) -> CmdResult<()> {
    worked.then_some(()).ok_or_else(|| CmdError::new("unsupported", "this engine cannot do it"))
}

#[cfg(not(windows))]
fn windows_only<T>() -> CmdResult<T> {
    Err(CmdError::new("unsupported", "this tool is only available on Windows"))
}

/// Open the search bar of the page and put the keyboard in it.
#[tauri::command]
pub async fn pane_find(app: AppHandle, id: String) -> CmdResult<()> {
    #[cfg(windows)]
    {
        let wv = tools::page(&app, &id)?;
        let _ = wv.set_focus();
        done(tools::ask_engine(&wv, |platform, tx| webview2::find(&platform, tx))?)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, id);
        windows_only()
    }
}

#[tauri::command]
pub async fn pane_print(app: AppHandle, id: String) -> CmdResult<()> {
    #[cfg(windows)]
    {
        let wv = tools::page(&app, &id)?;
        let _ = wv.set_focus();
        done(tools::ask_engine(&wv, |platform, tx| webview2::print(&platform, tx))?)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, id);
        windows_only()
    }
}

#[cfg(windows)]
#[tauri::command]
pub async fn pane_zoom(app: AppHandle, state: tauri::State<'_, crate::AppState>, id: String, step: webview2::Zoom) -> CmdResult<u16> {
    let wv = tools::page(&app, &id)?;
    let ephemeral = state.panes.entries.lock().get(&id).is_some_and(|e| crate::holding::is_ephemeral(e.private, &e.container, &e.tunnel));
    let size = tools::ask_engine(&wv, move |platform, tx| webview2::zoom(&platform, &id, ephemeral, step, tx))?;
    size.ok_or_else(|| CmdError::new("unsupported", "this engine cannot do it"))
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn pane_zoom(_app: AppHandle, _id: String, _step: String) -> CmdResult<u16> {
    windows_only()
}
