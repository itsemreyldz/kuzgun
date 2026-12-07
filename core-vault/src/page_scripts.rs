//! DOM scripts injected into web pages: cookie-banner rejection, the YouTube ad
//! skipper, the KUZGUN skin for search results and forced dark mode.
//!
//! Each file is one function expression taking its configuration, so the UI test
//! suite can load and run it directly. A script that does not apply to the
//! current page returns immediately.

use serde::Serialize;

pub const COOKIE_CLEANER_JS: &str = include_str!("page_scripts/cookie_cleaner.js");
pub const YOUTUBE_CLEANER_JS: &str = include_str!("page_scripts/youtube_cleaner.js");
pub const SEARCH_COCKPIT_JS: &str = include_str!("page_scripts/search_cockpit.js");
pub const FORCE_DARK_JS: &str = include_str!("page_scripts/force_dark.js");

#[derive(Debug, Clone, Default, Serialize)]
pub struct PageScriptConfig {
    #[serde(skip)]
    pub cookie_banners: bool,
    #[serde(skip)]
    pub youtube: bool,
    #[serde(skip)]
    pub search_cockpit: bool,
    /// Theme accent (`#RRGGBB`) used by the search skin.
    pub accent: String,
    /// Sites where the user switched the shield off.
    pub skip: Vec<String>,
    /// Extra hosts treated as the search engine / as YouTube (test builds only).
    pub search_hosts: Vec<String>,
    pub youtube_hosts: Vec<String>,
}

/// Every enabled script as one document-start bundle; empty if none is enabled.
pub fn bundle(cfg: &PageScriptConfig) -> String {
    let Ok(json) = serde_json::to_string(cfg) else { return String::new() };
    [
        (cfg.cookie_banners, COOKIE_CLEANER_JS),
        (cfg.youtube, YOUTUBE_CLEANER_JS),
        (cfg.search_cockpit, SEARCH_COCKPIT_JS),
    ]
    .iter()
    .filter(|(on, _)| *on)
    // `try`: one script failing on an odd page must not stop the others.
    .map(|(_, source)| format!("try {{ {source}({json}); }} catch (_) {{}}\n"))
    .collect()
}

/// Turn forced dark mode on or off. Evaluates to `"on"`, `"off"` or `"dark"`
/// (the page already is dark, so nothing was changed).
pub fn force_dark(on: bool) -> String {
    format!("{}({{\"on\":{on}}})", FORCE_DARK_JS.trim().trim_end_matches(';'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_enabled_scripts_are_bundled() {
        let mut cfg = PageScriptConfig { accent: "#10B981".into(), skip: vec!["a.example".into()], ..Default::default() };
        assert_eq!(bundle(&cfg), "");
        cfg.youtube = true;
        let js = bundle(&cfg);
        assert!(js.contains("kuzgunYoutube") && !js.contains("kuzgunCookies") && !js.contains("kuzgunSearch"));
        assert!(js.contains(r##""accent":"#10B981""##) && js.contains(r#""skip":["a.example"]"#));
        cfg.cookie_banners = true;
        cfg.search_cockpit = true;
        let all = bundle(&cfg);
        assert!(all.contains("kuzgunCookies") && all.contains("kuzgunSearch"));
        assert!(all.contains("Sonuçlar cihazınızda yerel olarak işlenir"));
    }

    #[test]
    fn force_dark_is_a_single_expression() {
        let on = force_dark(true);
        assert!(on.starts_with("(function kuzgunDark") && on.ends_with("({\"on\":true})"));
        assert!(force_dark(false).ends_with("({\"on\":false})"));
    }
}
