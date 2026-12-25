//! What must not get between a page and its next one. First, a page's messages: they ask for a new window, and the page
//! learns once that this way is open. Second, a navigation that brought no page: ended by the user, answered with nothing, or replaced by a download elsewhere.
//! The address bar goes back to where the pane really is; otherwise giving the same address again would only reload the
//! page that stayed.

use super::*;
use std::{
    collections::BTreeMap,
    sync::atomic::{AtomicU32, Ordering},
    time::Duration,
};

/// A navigation that ended may have been ended by the next one, which is heard of a moment later.
const SETTLE: Duration = Duration::from_millis(200);

/// The message of each pane that asked for an answer last.
static ONCE: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

fn once(url: &Url) -> Option<String> {
    // It goes back to the page inside a script: digits only.
    url.query_pairs().find(|(k, _)| k == "once").map(|(_, v)| v.chars().take_while(char::is_ascii_digit).take(12).collect()).filter(|v: &String| !v.is_empty())
}

/// A message came as a new window. One that asks for an answer gets it, so that the page does not send it again.
/// Whether it is news: the page repeats what was answered late.
pub(super) fn hear(app: &AppHandle, id: &str, url: &Url) -> bool {
    let Some(mark) = once(url) else { return true };
    if let Some(wv) = webview(app, id) {
        crate::tools::run_quietly(&wv, format!("window.__kuzgunHeard && window.__kuzgunHeard({mark})"));
    }
    ONCE.lock().insert(id.to_string(), mark.clone()) != Some(mark)
}

/// The same message again, in the page's own place: the answer was late.
pub(super) fn said_already(id: &str, url: &Url) -> bool {
    url.scheme() == CMD_SCHEME && once(url).is_some_and(|mark| ONCE.lock().get(id) == Some(&mark))
}

pub(super) fn forget(id: &str) {
    ONCE.lock().remove(id);
}

/// One count for the whole run: a pane made anew never starts behind the interface.
pub(super) fn next_mark() -> u32 {
    static MARKS: AtomicU32 = AtomicU32::new(0);
    MARKS.fetch_add(1, Ordering::Relaxed) + 1
}

/// The last navigation of pane `id` ended without a page.
pub(super) fn ended(app: &AppHandle, entries: &Arc<Mutex<HashMap<String, PaneEntry>>>, id: &str) {
    let Some(turn) = entries.lock().get(id).map(|e| e.turn) else { return };
    let (app, entries, id) = (app.clone(), entries.clone(), id.to_string());
    std::thread::spawn(move || {
        std::thread::sleep(SETTLE);
        let Some(wv) = webview(&app, &id) else { return };
        let Ok(here) = wv.url().map(String::from) else { return };
        let mark = {
            let mut live = entries.lock();
            let Some(e) = live.get_mut(&id).filter(|e| e.turn == turn && e.strayed_from(&here)) else { return };
            let mark = next_mark();
            e.keep_document(here.clone(), mark);
            mark
        };
        emit(&app, &PaneEvent::Kept { id: id.clone(), url: here, mark });
        #[cfg(windows)]
        let _ = wv.with_webview(move |platform| {
            if let Some(title) = crate::webview2::title(&platform) {
                emit(&app, &PaneEvent::Title { id, title: clip(&title, MAX_TITLE_CHARS) });
            }
        });
    });
}
