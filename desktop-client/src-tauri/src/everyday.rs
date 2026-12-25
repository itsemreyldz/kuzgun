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

/// What may be opened from the list: things to look at, read or listen to. A program, a script, an archive, a page or a
/// document that can hold a program of its own is only shown in its folder, where Windows says what it is.
const HARMLESS: &str = " pdf txt rtf odt ods odp docx xlsx pptx csv epub png jpg jpeg gif webp avif bmp tif tiff heic mp4 mkv webm mov avi wmv m4v mpg mpeg mp3 m4a aac ogg opus wav flac wma ";

fn opens(path: &std::path::Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| !e.contains(' ') && HARMLESS.contains(&format!(" {} ", e.to_ascii_lowercase())))
}

/// Open a saved download with the program Windows has for it. `false`: it is not one that is opened from here, so it was shown in its folder.
#[tauri::command]
pub(crate) fn download_open(state: tauri::State<'_, crate::AppState>, id: u64) -> CmdResult<bool> {
    crate::holding::mine(&state, id)?;
    let item = state
        .downloads
        .get(id)
        .filter(|i| i.state == crate::downloads::DownloadState::Saved)
        .ok_or_else(|| CmdError::new("not_found", "download has not been saved"))?;
    if !item.path.is_file() {
        return Err(CmdError::new("not_found", "the file was moved or deleted"));
    }
    let known = opens(&item.path);
    if known { open_file(&item.path) } else { crate::page_commands::reveal_in_file_manager(&item.path) }.map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(known)
}

/// As a double click on it would. Windows still asks where the file came from.
fn open_file(path: &std::path::Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Windows file names cannot contain quotes, so this cannot be escaped from.
        std::process::Command::new("explorer.exe").raw_arg(format!("\"{}\"", path.display())).spawn()?;
    }
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").arg(path).spawn()?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open").arg(path).spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_what_is_looked_at_and_nothing_that_runs() {
        for name in ["a.pdf", "Fatura 2026.PDF", "b.tar.png", "c.docx", "d.mp3"] {
            assert!(opens(std::path::Path::new(name)), "{name}");
        }
        for name in ["a.exe", "a.pdf.exe", "a.bat", "a.lnk", "a.docm", "a.html", "a.svg", "a.zip", "a.iso", "a", ".pdf", "a. ", "a.pdf txt"] {
            assert!(!opens(std::path::Path::new(name)), "{name}");
        }
    }
}
