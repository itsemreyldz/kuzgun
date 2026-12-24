//! DOM scripts injected into web pages: cookie-banner rejection, the YouTube ad
//! skipper, the KUZGUN skin for search results, forced dark mode and (only on
//! the user's request) filling or reading a login form.
//!
//! Each file is one function expression taking its configuration, so the UI test
//! suite can load and run it directly. A script that does not apply to the
//! current page returns immediately.

use crate::sites::SitePrefs;
use serde::Serialize;
use std::collections::BTreeMap;

pub const COOKIE_CLEANER_JS: &str = include_str!("page_scripts/cookie_cleaner.js");
pub const YOUTUBE_CLEANER_JS: &str = include_str!("page_scripts/youtube_cleaner.js");
pub const SEARCH_COCKPIT_JS: &str = include_str!("page_scripts/search_cockpit.js");
pub const FORCE_DARK_JS: &str = include_str!("page_scripts/force_dark.js");
pub const CODE_FILL_JS: &str = include_str!("page_scripts/code_fill.js");
const LOGIN_FILL_JS: &str = include_str!("page_scripts/login_fill.js");
const SIGNUP_FILL_JS: &str = include_str!("page_scripts/signup_fill.js");
/// Per-tab loudness; installed in every frame, does nothing until asked.
pub const VOLUME_JS: &str = include_str!("page_scripts/volume.js");
pub const PAGE_FILES_JS: &str = include_str!("page_scripts/page_files.js");
pub(crate) const TOOLS_JS: &str = include_str!("page_scripts/tools.js");
const CARD_FILL_JS: &str = include_str!("page_scripts/card_fill.js");
const AGENT_JS: &str = include_str!("page_scripts/agent.js");
pub const LOGIN_CAPTURE_JS: &str = include_str!("page_scripts/login_capture.js");

/// The file's function expression without its trailing semicolon, ready to call.
fn expression(source: &str) -> &str {
    source.trim().trim_end_matches(';')
}

/// What the in-page tools of one page are switched on to do.
#[derive(Debug, Clone, Default, Serialize)]
pub struct ToolsConfig {
    /// Per-site preferences, keyed by host.
    pub sites: BTreeMap<String, SitePrefs>,
    pub accent: String,
    pub hints: bool,
    /// Keyboard mode: key → action; empty when it is off.
    pub keys: BTreeMap<String, &'static str>,
    pub gestures: bool,
    /// Link preview: "", "alt" (while Alt is held) or "hover".
    pub preview: &'static str,
    /// Alt and a click open a link above the page.
    pub glance: bool,
    pub forms: bool,
    pub video: bool,
    pub clipboard: bool,
    pub dictionary: bool,
    /// Warm light strength in percent.
    pub warm: u8,
}

/// A call that installs the tools; `send` must be in scope where it is placed.
pub fn tools_install(config: &ToolsConfig) -> String {
    let Ok(json) = serde_json::to_string(config) else { return String::new() };
    format!("try {{ ({})(send, {json}); }} catch (_) {{}}", expression(&crate::lang::localize_script(TOOLS_JS, crate::lang::current())))
}

/// One request of the page agent (`agent.js`): the operation and its argument as JSON.
pub fn agent(op: &str, args: &serde_json::Value) -> String {
    format!("{}({}, {args})", expression(AGENT_JS), serde_json::Value::from(op))
}

/// Fill the payment form of the page. Evaluates to `"ok"`, `"no_form"` or `"insecure"`.
pub fn card_fill(holder: &str, number: &str, exp_month: u8, exp_year: u16) -> String {
    let card = serde_json::json!({ "holder": holder, "number": number, "exp_month": exp_month, "exp_year": exp_year });
    format!("{}({card})", expression(CARD_FILL_JS))
}

/// Fill the sign-in form of the page, if it still is on `origin`. Evaluates to
/// `"ok"`, `"user_only"`, `"no_form"` or `"origin"`.
pub fn login_fill(origin: &str, username: &str, password: &str) -> String {
    // JSON is a JavaScript literal, so no value can break out of the call.
    let login = serde_json::json!({ "origin": origin, "username": username, "password": password });
    format!("{}({login})", expression(LOGIN_FILL_JS))
}

/// Fill a sign-up form with an alias, if the page still is on `origin`. With an
/// empty `address` it only looks. Evaluates to the password length limit (looking),
/// `"ok"`, `"mail_only"`, `"no_form"` or `"origin"`.
pub fn signup_fill(origin: &str, address: &str, password: &str) -> String {
    let job = serde_json::json!({ "origin": origin, "address": address, "password": password });
    format!("{}({job})", expression(SIGNUP_FILL_JS))
}

/// Write a one-time code into the page, if it still is on `origin`. Evaluates to
/// `"ok"`, `"no_form"` or `"origin"`.
pub fn code_fill(origin: &str, code: &str) -> String {
    let job = serde_json::json!({ "origin": origin, "code": code });
    format!("{}({job})", expression(CODE_FILL_JS))
}

/// Evaluates to `{username, password, title}` or `null`.
pub fn login_capture() -> String {
    format!("{}()", expression(LOGIN_CAPTURE_JS))
}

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
    .map(|(_, source)| format!("try {{ {}({json}); }} catch (_) {{}}\n", crate::lang::localize_script(source, crate::lang::current())))
    .collect()
}

/// Turn forced dark mode on or off. Evaluates to `"on"`, `"off"` or `"dark"`
/// (the page already is dark, so nothing was changed).
pub fn force_dark(on: bool) -> String {
    format!("{}({{\"on\":{on}}})", expression(FORCE_DARK_JS))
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
    fn login_values_cannot_break_out_of_the_fill_call() {
        let js = login_fill("https://a.example", "a\"});alert(1);//", "p\\n");
        assert!(js.starts_with("// Run by the shell") && js.contains("(function kuzgunFill"));
        assert!(js.contains(r#""username":"a\"});alert(1);//""#), "{js}");
        assert!(js.contains(r#""password":"p\\n""#), "{js}");
        assert!(login_capture().ends_with("})()"));
    }

    #[test]
    fn force_dark_is_a_single_expression() {
        let on = force_dark(true);
        assert!(on.starts_with("(function kuzgunDark") && on.ends_with("({\"on\":true})"));
        assert!(force_dark(false).ends_with("({\"on\":false})"));
    }
}
