//! Downloads KUZGUN fetches itself, in pieces: from an address the user gives,
//! or by taking over a large download a page started.

use crate::downloads::segmented::{self, Fault, Job, Outcome};
use crate::downloads::why::Why;
use crate::{downloads_changed, gamer, media, page_commands, AppState, CmdError, CmdResult, DownloadState};
use core_vault::ai;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State, Url};

fn agent_for(state: &AppState, url: &Url) -> ureq::Agent {
    // The engine goes straight to local addresses too; the proxy refuses them.
    segmented::agent(state.dpi_port.filter(|_| !ai::is_local(url)))
}

/// Run a job on its own thread and record how it ends.
fn drive(app: &AppHandle, id: u64, job: Arc<Job>, path: PathBuf, whole: Option<segmented::Response>) {
    let (app, order) = (app.clone(), job.order());
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let (downloads, pulse) = (state.downloads.clone(), state.pulse.clone());
        let limit = || downloads.limit(pulse.active().then_some(gamer::DOWNLOAD_LIMIT));
        let progress = |received| {
            if downloads.progress(id, received, job.total()) {
                downloads_changed(&app);
            }
        };
        let changed = match job.run(order, &agent_for(&state, job.url()), whole, &path, &limit, &progress) {
            Outcome::Done => downloads.finish(id, DownloadState::Ready),
            // Whoever stopped it has already said what it is now.
            Outcome::Stopped => false,
            Outcome::Broken if job.ranged() => downloads.interrupt(id),
            Outcome::Broken => downloads.fail(id, Some(Why::Cut)),
            Outcome::Failed(why) => downloads.fail(id, Some(why)),
        };
        if changed {
            downloads_changed(&app);
        }
    });
}

/// Go on with one of our own downloads; false when `id` is not one.
pub(crate) fn go_on(app: &AppHandle, state: &AppState, id: u64) -> bool {
    let Some((job, path)) = state.downloads.job(id) else { return false };
    drive(app, id, job, path, None);
    true
}

/// Ask the server about `url`. Every address it leads to passes the Shield, and
/// a public one cannot lead into the local network.
pub(crate) async fn look(app: &AppHandle, url: Url) -> CmdResult<segmented::Found> {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let allowed = |target: &Url| media::reachable(&state.shield, target, &url);
        segmented::probe(&agent_for(&state, &url), &url, &allowed).map_err(|e| match e {
            Fault::Refused => CmdError::new("blocked", "this address cannot be downloaded"),
            Fault::Network(why) => CmdError::new("network", why),
        })
    })
    .await
    .map_err(CmdError::internal)?
}

fn start(app: &AppHandle, state: &AppState, found: segmented::Found) -> CmdResult<u64> {
    if core_vault::protect::deceptive_file_name(&found.name) {
        return Err(CmdError::new("deceptive_name", "the file name hides what it is"));
    }
    let job = Arc::new(Job::new(&found));
    let host = found.url.host_str().unwrap_or_default().to_string();
    let (id, path) = state.downloads.begin_own(&found.name, &host, job.clone()).map_err(|e| CmdError::new("io", e.to_string()))?;
    drive(app, id, job, path, found.response_for_whole());
    downloads_changed(app);
    Ok(id)
}

#[tauri::command]
pub(crate) async fn download_url(app: AppHandle, state: State<'_, AppState>, url: String) -> CmdResult<u64> {
    state.with_vault(|_| Ok(()))?;
    let url = Url::parse(url.trim()).map_err(|_| CmdError::new("invalid_input", "not a web address"))?;
    let found = look(&app, url).await?;
    start(&app, &state, found)
}

/// Fetch a running page download over several connections instead. The original
/// is given up only once the server has shown that it can serve pieces of it.
#[tauri::command]
pub(crate) async fn download_split(app: AppHandle, state: State<'_, AppState>, id: u64) -> CmdResult<u64> {
    crate::holding::mine(&state, id)?;
    let refused = || CmdError::new("no_ranges", "this download cannot be split");
    let (url, total) = state.downloads.page_source(id).ok_or_else(refused)?;
    state.panes.refuse_tunnelled(&state.downloads.pane_of(id))?;
    let found = look(&app, Url::parse(&url).map_err(|_| refused())?).await?;
    // Without the page's cookies the server may answer with something else.
    if !found.ranged || (total > 0 && found.total != total) {
        return Err(refused());
    }
    let new = start(&app, &state, found)?;
    page_commands::stop_download(&app, &state, id);
    state.downloads.remove(id);
    downloads_changed(&app);
    Ok(new)
}
