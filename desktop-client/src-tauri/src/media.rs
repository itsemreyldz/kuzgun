//! Media a page plays: what can be saved, and saving or converting it. Direct
//! files are downloaded as they are; playlists and format changes use the
//! user's own ffmpeg. Protected (DRM) and YouTube streams are not offered.

pub mod page;

use crate::{tools, AppState, CmdError, CmdResult};
use core_vault::{
    ai,
    shield::{Request, ResourceType, Shield},
};
use parking_lot::Mutex;
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, State};
use tauri::Url;

const PER_PAGE: usize = 30;
const HOPS: usize = 4;
const MAX_DOWNLOAD: u64 = 4 * 1024 * 1024 * 1024;
const FILES: [&str; 8] = ["mp4", "webm", "mkv", "mp3", "m4a", "ogg", "wav", "flac"];

/// pane id → (page address, media address), newest last.
static SEEN: Mutex<BTreeMap<String, Vec<(String, String)>>> = Mutex::new(BTreeMap::new());

fn extension(url: &Url) -> String {
    let name = url.path().rsplit('/').next().unwrap_or_default();
    name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}

/// Is this request something worth offering to save?
fn savable(url: &Url, media_request: bool) -> bool {
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let host = url.host_str().unwrap_or_default();
    if host.ends_with("googlevideo.com") || host.ends_with("youtube.com") {
        return false;
    }
    let ext = extension(url);
    // `.ts` and `.m4s` are pieces of a playlist, not something to keep.
    if matches!(ext.as_str(), "ts" | "m4s") {
        return false;
    }
    media_request || ext == "m3u8" || FILES.contains(&ext.as_str())
}

/// Remember a media request of a page; true when it is the first one for it.
pub fn note(pane: &str, page: &str, url: &str, media_request: bool) -> bool {
    let Ok(parsed) = Url::parse(url) else { return false };
    if !savable(&parsed, media_request) {
        return false;
    }
    let mut seen = SEEN.lock();
    let list = seen.entry(pane.to_string()).or_default();
    let first = !list.iter().any(|(p, _)| p == page);
    if !list.iter().any(|(p, u)| p == page && u == url) {
        list.push((page.to_string(), url.to_string()));
        if list.len() > PER_PAGE {
            list.remove(0);
        }
    }
    first
}

pub fn forget() {
    SEEN.lock().clear();
    page::forget();
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Stream {
    pub url: String,
    pub name: String,
    /// A playlist needs ffmpeg to become a file.
    pub playlist: bool,
}

fn stream(url: &str) -> Stream {
    let parsed = Url::parse(url).ok();
    let name = parsed
        .as_ref()
        .and_then(|u| u.path_segments()?.next_back().map(str::to_string))
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "medya".into());
    Stream { url: url.to_string(), name, playlist: parsed.is_some_and(|u| extension(&u) == "m3u8") }
}

fn without_fragment(url: &str) -> &str {
    url.split('#').next().unwrap_or_default()
}

fn found(pane: &str, page: &str) -> Vec<Stream> {
    let page = without_fragment(page);
    SEEN.lock()
        .get(pane)
        .map(|list| list.iter().filter(|(p, _)| without_fragment(p) == page).map(|(_, u)| stream(u)).collect())
        .unwrap_or_default()
}

#[tauri::command]
pub fn media_streams(id: String, page: String) -> Vec<Stream> {
    found(&id, &page)
}

// ───────────────────────────── ffmpeg ─────────────────────────────

fn quiet(program: &Path) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // no console window
    }
    command
}

/// The chosen ffmpeg, or one found on the PATH.
fn ffmpeg(state: &AppState) -> CmdResult<PathBuf> {
    let chosen = state.with_vault(|v| Ok(v.data().local.ffmpeg.clone()))?;
    let program = PathBuf::from(if chosen.is_empty() { "ffmpeg" } else { &chosen });
    match quiet(&program).arg("-version").output() {
        Ok(out) if out.status.success() => Ok(program),
        _ => Err(CmdError::new("no_ffmpeg", "ffmpeg was not found")),
    }
}

#[tauri::command]
pub async fn ffmpeg_ready(state: State<'_, AppState>) -> CmdResult<bool> {
    Ok(ffmpeg(&state).is_ok())
}

/// Let the user point at their ffmpeg; only a file picked here is ever run.
#[tauri::command]
pub async fn ffmpeg_pick(app: AppHandle, state: State<'_, AppState>) -> CmdResult<bool> {
    let Some(path) = tools::pick_file(&app, "ffmpeg", &["exe", "cmd"]).await else { return Ok(false) };
    let path = path.display().to_string();
    state.edit(|d| {
        d.local.ffmpeg = path;
        Ok(())
    })?;
    ffmpeg(&state).map(|_| true)
}

fn output_extension(format: &str) -> CmdResult<&'static str> {
    FILES.into_iter().find(|f| *f == format).ok_or_else(|| CmdError::new("invalid_input", "unknown format"))
}

/// Arguments that turn `input` into `output`; the protocol list keeps a playlist
/// from reading files on this computer.
fn arguments(input: &str, output: &Path, from_web: bool) -> Vec<std::ffi::OsString> {
    let protocols = if from_web { "http,https,tcp,tls,crypto" } else { "file,crypto" };
    let mut args: Vec<std::ffi::OsString> =
        ["-nostdin", "-y", "-protocol_whitelist", protocols, "-i", input].iter().map(Into::into).collect();
    args.push(output.into());
    args
}

async fn run_ffmpeg(program: PathBuf, args: Vec<std::ffi::OsString>) -> CmdResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let out = quiet(&program).args(args).output().map_err(|e| CmdError::new("io", e.to_string()))?;
        if out.status.success() {
            return Ok(());
        }
        let log = String::from_utf8_lossy(&out.stderr);
        let reason = log.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or_default();
        Err(CmdError::new("convert", reason.chars().take(200).collect::<String>()))
    })
    .await
    .map_err(CmdError::internal)?
}

/// Pick a sound or video file and write it in another format.
#[tauri::command]
pub async fn convert_media(app: AppHandle, state: State<'_, AppState>, format: String) -> CmdResult<Option<String>> {
    let extension = output_extension(&format)?;
    let program = ffmpeg(&state)?;
    let Some(source) = tools::pick_file(&app, core_vault::lang::tr("Ses veya video"), &FILES).await else { return Ok(None) };
    let stem = source.file_stem().and_then(|n| n.to_str()).unwrap_or("medya");
    let name = tools::safe_name(stem, extension);
    let Some(target) = tools::pick_save(&app, &name, core_vault::lang::tr("Ses veya video"), extension).await else { return Ok(None) };
    if target == source {
        return Err(CmdError::new("invalid_input", "choose another name for the result"));
    }
    run_ffmpeg(program, arguments(&source.display().to_string(), &target, false)).await?;
    Ok(Some(target.display().to_string()))
}

// ───────────────────────────── saving from a page ─────────────────────────────

/// A page may offer files of its own site, or of public ones — never make
/// KUZGUN reach into the local network on its behalf.
pub(crate) fn reachable(shield: &Shield, target: &Url, page: &Url) -> bool {
    let request = Request { url: target.as_str(), source_url: Some(page.as_str()), resource_type: ResourceType::Media };
    matches!(target.scheme(), "http" | "https")
        && (target.origin() == page.origin() || !ai::is_local(target))
        && !shield.check(&request).is_blocked()
}

/// Other sites learn only which site asked, not which page, as in the engine.
fn referrer(target: &Url, page: &Url) -> String {
    if target.origin() == page.origin() {
        without_fragment(page.as_str()).to_string()
    } else {
        format!("{}/", page.origin().ascii_serialization())
    }
}

/// Ask for a file of the page, following redirects past the same guards.
fn open(shield: &Shield, url: &str, page: &Url) -> CmdResult<(Url, crate::downloads::segmented::Response)> {
    let refused = || CmdError::new("blocked", "this file cannot be saved");
    let mut target = Url::parse(url).map_err(|_| refused())?;
    let config = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(15))).max_redirects(0).build();
    let agent = ureq::Agent::new_with_config(config);
    for _ in 0..HOPS {
        if !reachable(shield, &target, page) {
            return Err(refused());
        }
        let response = agent
            .get(target.as_str())
            .header("referer", referrer(&target, page))
            .call()
            .map_err(|e| CmdError::new("network", e.to_string()))?;
        if !response.status().is_redirection() {
            return Ok((target, response));
        }
        let next = response.headers().get("location").and_then(|v| v.to_str().ok());
        target = next.and_then(|to| target.join(to).ok()).ok_or_else(refused)?;
    }
    Err(refused())
}

/// Written beside the target and renamed, so a broken download leaves nothing.
fn store(mut response: crate::downloads::segmented::Response, to: &Path) -> CmdResult<()> {
    let io = |e: std::io::Error| CmdError::new("io", e.to_string());
    let part = to.with_extension("part");
    let result = (|| {
        let mut file = std::fs::File::create(&part).map_err(io)?;
        let mut body = std::io::Read::take(response.body_mut().with_config().limit(MAX_DOWNLOAD).reader(), MAX_DOWNLOAD);
        std::io::copy(&mut body, &mut file).map_err(io)?;
        drop(file);
        std::fs::rename(&part, to).map_err(io)?;
        crate::downloads::segmented::mark_from_web(to);
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    result
}

fn download(shield: &Shield, url: &str, page: &str, to: &Path) -> CmdResult<()> {
    let page = Url::parse(page).map_err(|_| CmdError::new("blocked", "this file cannot be saved"))?;
    store(open(shield, url, &page)?.1, to)
}

/// Save what the page plays. `format` empty keeps the file as it is.
#[tauri::command]
pub async fn media_download(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    page: String,
    url: String,
    format: String,
) -> CmdResult<Option<String>> {
    state.panes.refuse_tunnelled(&id)?;
    // Only what this page itself asked for can be saved.
    let item = found(&id, &page)
        .into_iter()
        .find(|s| s.url == url)
        .ok_or_else(|| CmdError::new("not_found", "the page did not play this"))?;
    let as_is = format.is_empty() && !item.playlist;
    let original = Url::parse(&url).map(|u| extension(&u)).unwrap_or_default();
    let ext = if as_is {
        FILES.into_iter().find(|f| *f == original).unwrap_or("mp4")
    } else {
        output_extension(if format.is_empty() { "mp4" } else { &format })?
    };
    let program = if as_is { None } else { Some(ffmpeg(&state)?) };
    let stem = item.name.rsplit_once('.').map(|(s, _)| s).unwrap_or(&item.name);
    let Some(target) = tools::pick_save(&app, &tools::safe_name(stem, ext), core_vault::lang::tr("Medya"), ext).await else { return Ok(None) };

    match program {
        Some(program) => {
            let parsed = Url::parse(&url).map_err(CmdError::internal)?;
            let from = Url::parse(&page).map_err(CmdError::internal)?;
            if !reachable(&state.shield, &parsed, &from) {
                return Err(CmdError::new("blocked", "this file cannot be saved"));
            }
            run_ffmpeg(program, arguments(parsed.as_str(), &target, true)).await?;
        }
        None => {
            let (shield, to) = (state.shield.clone(), target.clone());
            tauri::async_runtime::spawn_blocking(move || download(&shield, &url, &page, &to))
                .await
                .map_err(CmdError::internal)??;
        }
    }
    Ok(Some(target.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offers_files_and_playlists_but_not_pieces_or_youtube() {
        let ok = |u: &str, media| savable(&Url::parse(u).unwrap(), media);
        assert!(ok("https://a.example/film.mp4?x=1", false));
        assert!(ok("https://a.example/list.m3u8", false));
        assert!(ok("https://a.example/stream", true));
        assert!(!ok("https://a.example/seg001.ts", true));
        assert!(!ok("https://a.example/page.html", false));
        assert!(!ok("https://r3---sn.googlevideo.com/videoplayback", true));
        assert!(!ok("blob:https://a.example/1", true));
    }

    #[test]
    fn lists_only_what_the_current_page_played() {
        assert!(note("test-pane", "https://a.example/1", "https://cdn.example/one.mp3", true));
        assert!(!note("test-pane", "https://a.example/1", "https://cdn.example/two.m3u8", false));
        assert!(note("test-pane", "https://a.example/2", "https://cdn.example/three.mp4", true));
        let first = found("test-pane", "https://a.example/1#t=3");
        assert_eq!(first.iter().map(|s| (s.name.as_str(), s.playlist)).collect::<Vec<_>>(), [("one.mp3", false), ("two.m3u8", true)]);
        assert!(found("other", "https://a.example/1").is_empty());
    }

    #[test]
    fn a_web_playlist_cannot_read_local_files() {
        let args = arguments("https://a.example/x.m3u8", Path::new("out.mp4"), true);
        let list = args[3].to_string_lossy().into_owned();
        assert!(!list.split(',').any(|p| p == "file"));
        assert_eq!(args.last().unwrap(), "out.mp4");
        assert!(output_extension("exe").is_err());
    }

    #[test]
    fn other_sites_learn_only_which_site_asked() {
        let page = Url::parse("https://a.example/yazi?oturum=1#bas").unwrap();
        let url = |u: &str| Url::parse(u).unwrap();
        assert_eq!(referrer(&url("https://cdn.example/a.mp4"), &page), "https://a.example/");
        assert_eq!(referrer(&url("https://a.example/a.mp4"), &page), "https://a.example/yazi?oturum=1");
    }

    #[test]
    fn never_reaches_the_local_network_for_a_public_page() {
        let shield = Shield::with_defaults();
        let page = Url::parse("https://a.example/").unwrap();
        let url = |u: &str| Url::parse(u).unwrap();
        assert!(reachable(&shield, &url("https://cdn.example/a.mp4"), &page));
        assert!(!reachable(&shield, &url("http://192.168.1.1/a.mp4"), &page));
        assert!(reachable(&shield, &url("http://127.0.0.1:5000/a.mp4"), &url("http://127.0.0.1:5000/p")));
    }
}
