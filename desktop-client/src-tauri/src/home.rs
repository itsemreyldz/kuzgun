//! The new-tab page: pinned sites and the news reader. Feeds are fetched only when
//! the user asks for the news.

use core_vault::{feeds, library, migrator::DockApp};
use serde::Serialize;
use tauri::{AppHandle, Manager, State, Url};

use crate::{watcher, AppState, CmdError, CmdResult, VaultView};

#[tauri::command]
pub async fn pins_set(state: State<'_, AppState>, pins: Vec<DockApp>) -> CmdResult<VaultView> {
    Ok(state.edit(|d| library::set_pins(d, &pins))?.1)
}

/// The note about what is new was closed; it does not come back.
#[tauri::command]
pub async fn whats_new_close(state: State<'_, AppState>) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            d.whats_new = false;
            Ok(())
        })?
        .1)
}

/// The page where the user, and nobody else, picks the default browser.
#[tauri::command]
pub async fn default_apps_open() -> CmdResult<()> {
    #[cfg(windows)]
    std::process::Command::new("explorer.exe").arg("ms-settings:defaultapps").spawn().map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(())
}

fn read_feed(state: &AppState, address: &str) -> Option<feeds::Feed> {
    let mut feed = feeds::parse(&watcher::fetch(state, address)?).ok()?;
    let base = Url::parse(address).ok()?;
    feed.items.retain_mut(|item| match base.join(&item.url) {
        Ok(url) if matches!(url.scheme(), "http" | "https") => {
            item.url = url.to_string();
            true
        }
        _ => false,
    });
    Some(feed)
}

async fn off_thread<T: Send + 'static>(app: AppHandle, work: impl FnOnce(&AppState) -> T + Send + 'static) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(move || work(&app.state::<AppState>())).await.map_err(CmdError::internal)
}

#[tauri::command]
pub async fn feed_add(app: AppHandle, state: State<'_, AppState>, url: String) -> CmdResult<VaultView> {
    state.with_vault(|_| Ok(()))?;
    let url = url.trim().to_string();
    let address = if url.contains("://") { url } else { format!("https://{url}") };
    let wanted = address.clone();
    let feed = off_thread(app, move |state| read_feed(state, &wanted))
        .await?
        .ok_or_else(|| CmdError::new("invalid_input", "no news feed at this address"))?;
    let title = if feed.title.is_empty() { address.clone() } else { feed.title };
    Ok(state.edit(|d| library::feed_add(d, &title, &address))?.1)
}

#[tauri::command]
pub async fn feed_remove(state: State<'_, AppState>, url: String) -> CmdResult<VaultView> {
    Ok(state
        .edit(|d| {
            library::feed_remove(d, &url);
            Ok(())
        })?
        .1)
}

#[derive(Serialize)]
pub struct NewsItem {
    feed: String,
    title: String,
    url: String,
    published: String,
}

#[derive(Serialize)]
pub struct News {
    items: Vec<NewsItem>,
    /// Names of the feeds that could not be read.
    failed: Vec<String>,
}

#[tauri::command]
pub async fn feed_news(app: AppHandle, state: State<'_, AppState>) -> CmdResult<News> {
    let wanted = state.with_vault(|v| Ok(v.data().feeds.clone()))?;
    off_thread(app, move |state| {
        let mut news = News { items: Vec::new(), failed: Vec::new() };
        for source in wanted {
            match read_feed(state, &source.url) {
                Some(feed) => news.items.extend(feed.items.into_iter().map(|i| NewsItem { feed: source.title.clone(), title: i.title, url: i.url, published: i.published })),
                None => news.failed.push(source.title),
            }
        }
        news
    })
    .await
}
