//! The download shelf: a finished download or a screenshot goes straight into a
//! site's upload box, by dragging it there or with one click.

use crate::{downloads::DownloadState, downloads_changed, panes, tools, AppState, CmdError, CmdResult};
use base64::Engine;
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::{AppHandle, State};

const MAX_PICTURE_BYTES: usize = 40 * 1024 * 1024;

/// A file of the list that is complete and still on disk.
fn file(state: &AppState, id: u64) -> CmdResult<PathBuf> {
    crate::holding::mine(state, id)?;
    state
        .downloads
        .get(id)
        .filter(|d| matches!(d.state, DownloadState::Ready | DownloadState::Saved) && d.path.is_file())
        .map(|d| d.path)
        .ok_or_else(|| CmdError::new("not_found", "the file is not ready"))
}

/// Put a picture made in KUZGUN on the shelf. It is temporary like any download.
#[tauri::command]
pub async fn shelf_add(app: AppHandle, state: State<'_, AppState>, name: String, data: String) -> CmdResult<u64> {
    state.with_vault(|_| Ok(()))?;
    if data.len() > MAX_PICTURE_BYTES / 3 * 4 {
        return Err(CmdError::new("invalid_input", "the picture is too large"));
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(CmdError::internal)?;
    let io = |e: std::io::Error| CmdError::new("io", e.to_string());
    let (id, path) = state.downloads.begin("shelf", &name, "", bytes.len() as u64).map_err(io)?;
    let written = std::fs::write(path, bytes);
    match &written {
        Ok(_) => state.downloads.finish(id, DownloadState::Ready),
        Err(e) => state.downloads.fail(id, Some(e.into())),
    };
    downloads_changed(&app);
    written.map_err(io)?;
    Ok(id)
}

/// The upload box the user is on, else the first usable one.
const FIND_INPUT: &str = "(() => { const all = [...document.querySelectorAll('input[type=file]')].filter((i) => !i.disabled); \
     return all.find((i) => i === document.activeElement) || all[0] || null; })()";

/// "Bu sayfaya yükle": hand the file to the page's upload box.
#[tauri::command]
pub async fn shelf_upload(app: AppHandle, state: State<'_, AppState>, pane: String, id: u64) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let path = file(&state, id)?;
    let wv = panes::webview(&app, &pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    let params = json!({ "expression": FIND_INPUT, "returnByValue": false }).to_string();
    let reply: Value = serde_json::from_str(&tools::devtools(&wv, "Runtime.evaluate", params)?).map_err(CmdError::internal)?;
    let object = reply["result"]["objectId"].as_str().ok_or_else(|| CmdError::new("no_upload_box", "no upload box"))?;
    let params = json!({ "files": [path], "objectId": object }).to_string();
    tools::devtools(&wv, "DOM.setFileInputFiles", params)?;
    Ok(())
}

/// Start a real drag of the file, as File Explorer would. The mouse button is
/// still down when this is called.
#[tauri::command]
pub async fn shelf_drag(app: AppHandle, state: State<'_, AppState>, id: u64) -> CmdResult<()> {
    state.with_vault(|_| Ok(()))?;
    let path = file(&state, id)?;
    #[cfg(windows)]
    app.run_on_main_thread(move || {
        if let Err(e) = drag(&path) {
            eprintln!("drag failed: {e}");
        }
    })
    .map_err(CmdError::internal)?;
    #[cfg(not(windows))]
    let _ = (app, path);
    Ok(())
}

#[cfg(windows)]
fn drag(path: &std::path::Path) -> windows_core::Result<()> {
    use windows::Win32::{
        System::{
            Com::IDataObject,
            Ole::{IDropSource, OleInitialize, DROPEFFECT_COPY},
        },
        UI::Shell::{BHID_DataObject, IShellItem, SHCreateItemFromParsingName, SHDoDragDrop},
    };
    use windows_core::HSTRING;
    // SAFETY: called on the UI thread; every object lives until the drag ends.
    unsafe {
        // Already initialised by the window toolkit in most runs.
        let _ = OleInitialize(None);
        let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None)?;
        let data: IDataObject = item.BindToHandler(None, &BHID_DataObject)?;
        // Copy only: the file stays on the shelf.
        SHDoDragDrop(None, &data, None::<&IDropSource>, DROPEFFECT_COPY)?;
    }
    Ok(())
}
