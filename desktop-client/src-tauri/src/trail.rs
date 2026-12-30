//! The pages one tab came through, as its own engine keeps them, and going back to one of them.
//! Nothing is stored here: the list lives and dies with the tab, and each tab has only its own.

use crate::{panes, tools, AppState, CmdError, CmdResult};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager, State};

/// As many steps as a menu can show on either side of the page in front.
const SIDE: usize = 15;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Step {
    /// The engine's own number of the entry.
    entry: i64,
    title: String,
    url: String,
    /// Steps from the page in front: below zero is back.
    away: i64,
}

fn steps(history: &Value) -> Vec<Step> {
    let Some(entries) = history["entries"].as_array() else { return Vec::new() };
    let here = history["currentIndex"].as_i64().unwrap_or(0);
    entries
        .iter()
        .enumerate()
        .filter_map(|(i, e)| {
            let (away, url) = (i as i64 - here, e["url"].as_str()?);
            // The empty page a tab is born with is no place to go back to.
            (away.unsigned_abs() as usize <= SIDE && panes::is_page_url(url)).then(|| Step {
                entry: e["id"].as_i64().unwrap_or(-1),
                title: e["title"].as_str().unwrap_or_default().chars().take(200).collect(),
                url: url.chars().take(2000).collect(),
                away,
            })
        })
        .collect()
}

fn read(wv: &tauri::Webview) -> CmdResult<Vec<Step>> {
    let json = tools::devtools(wv, "Page.getNavigationHistory", "{}".into())?;
    Ok(steps(&serde_json::from_str(&json).map_err(CmdError::internal)?))
}

fn page(app: &AppHandle, state: &AppState, id: &str) -> CmdResult<tauri::Webview> {
    state.with_vault(|_| Ok(()))?;
    if !panes::valid_id(id) {
        return Err(CmdError::new("invalid_input", "invalid pane id"));
    }
    app.get_webview(&panes::label(id)).ok_or_else(|| CmdError::new("not_found", "the page is not open"))
}

#[tauri::command]
pub async fn pane_trail(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Vec<Step>> {
    read(&page(&app, &state, &id)?)
}

/// Go to one entry of this tab. The number is looked up again: the page may have moved on while the menu was open.
/// The engine asks before it would send a form a second time.
#[tauri::command]
pub async fn pane_trail_go(app: AppHandle, state: State<'_, AppState>, id: String, entry: i64) -> CmdResult<()> {
    let wv = page(&app, &state, &id)?;
    if !read(&wv)?.iter().any(|s| s.entry == entry && s.away != 0) {
        return Err(CmdError::new("not_found", "this page is no longer in the tab's history"));
    }
    tools::devtools(&wv, "Page.navigateToHistoryEntry", serde_json::json!({ "entryId": entry }).to_string()).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_steps_are_counted_from_the_page_in_front() {
        let history = serde_json::json!({ "currentIndex": 2, "entries": [
            { "id": 4, "url": "about:blank", "title": "" },
            { "id": 7, "url": "https://a.example/", "title": "A" },
            { "id": 9, "url": "https://b.example/x", "title": "B" },
            { "id": 12, "url": "https://c.example/", "title": "C" },
        ]});
        let found: Vec<(i64, i64)> = steps(&history).iter().map(|s| (s.entry, s.away)).collect();
        assert_eq!(found, [(7, -1), (9, 0), (12, 1)]);
        assert!(steps(&Value::Null).is_empty());
    }

    #[test]
    fn a_long_history_is_cut_to_what_a_menu_can_show() {
        let entries: Vec<Value> = (0..100).map(|i| serde_json::json!({ "id": i, "url": format!("https://a.example/{i}"), "title": "x".repeat(900) })).collect();
        let found = steps(&serde_json::json!({ "currentIndex": 50, "entries": entries }));
        assert_eq!((found.len(), found[0].away, found[30].away), (31, -15, 15));
        assert_eq!(found[0].title.len(), 200);
    }
}
