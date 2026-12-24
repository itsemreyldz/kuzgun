//! The colour a page names for browser chrome (`<meta name="theme-color">`), read once when it
//! has loaded, so the toolbar can wear it. Only a short string comes back from the page and
//! only a plain #RRGGBB leaves this module: whatever else a site writes there is no colour.

use crate::{panes, panes::PaneEvent, AppState};
use tauri::{AppHandle, Manager};

/// Reads one attribute: nothing is added to the page.
pub const SCRIPT: &str = r#"(() => {
  const named = [...document.querySelectorAll('meta[name="theme-color"]')];
  const meta = named.find((m) => !m.media || matchMedia(m.media).matches);
  return meta ? String(meta.content).slice(0, 64) : '';
})()"#;

/// `#RRGGBB` for a hex (3, 6 or 8 digits) or `rgb()`/`rgba()` colour; `None` for everything else.
pub fn parse(css: &str) -> Option<String> {
    let css = css.trim();
    if css.len() > 64 {
        return None;
    }
    if let Some(hex) = css.strip_prefix('#') {
        if !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        return match hex.len() {
            3 => Some(format!("#{}", hex.chars().flat_map(|c| [c, c]).collect::<String>().to_ascii_uppercase())),
            6 | 8 => Some(format!("#{}", hex[..6].to_ascii_uppercase())),
            _ => None,
        };
    }
    let lower = css.to_ascii_lowercase();
    let inside = lower.strip_prefix("rgba(").or_else(|| lower.strip_prefix("rgb("))?.strip_suffix(')')?;
    let numbers: Vec<&str> = inside.split(|c: char| c == ',' || c == '/' || c.is_whitespace()).filter(|part| !part.is_empty()).collect();
    if numbers.len() < 3 || numbers.len() > 4 {
        return None;
    }
    let mut rgb = [0u8; 3];
    for (slot, part) in rgb.iter_mut().zip(&numbers) {
        *slot = part.parse::<u8>().ok()?;
    }
    Some(format!("#{:02X}{:02X}{:02X}", rgb[0], rgb[1], rgb[2]))
}

/// After a page has loaded: tell the interface its colour. Nothing runs when the user has the
/// site tint off, and the engine call waits on its own thread, never in the engine's callback.
pub fn read(app: &AppHandle, id: &str) {
    let state = app.state::<AppState>();
    if !state.with_vault(|v| Ok(v.data().theme.site_tint && v.data().theme.tone == core_vault::migrator::Tone::Site)).unwrap_or(false) {
        return;
    }
    let Some(wv) = panes::webview(app, id) else { return };
    let (app, id) = (app.clone(), id.to_string());
    std::thread::spawn(move || {
        let color = crate::tools::evaluate_quietly(&wv, SCRIPT, false).ok().and_then(|v| v.as_str().and_then(parse));
        panes::emit(&app, &PaneEvent::Tint { id, color });
    });
}

#[cfg(test)]
mod tests;
