//! What the user chose for one site: hidden page elements, reading comfort and
//! video preferences. Kept in the vault, applied when a page of the site loads.

use crate::migrator::VaultData;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

const MAX_SITES: usize = 500;
const MAX_HIDDEN: usize = 100;
const MAX_SELECTOR_CHARS: usize = 400;
/// The longest style sheet or script the user can attach to a site.
const MAX_RULE_CHARS: usize = 20_000;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SitePrefs {
    pub host: String,
    /// CSS selectors the user asked to keep hidden.
    pub hidden: Vec<String>,
    /// Text size in percent; 0 leaves the page alone.
    pub font_scale: u16,
    /// "", "serif", "sans" or "mono".
    pub font: String,
    /// Video playback speed in percent; 0 leaves the player alone.
    pub video_speed: u16,
    /// Preferred video quality (a player label such as "hd1080"); "" = automatic.
    pub video_quality: String,
    /// The wheel over a playing video changes how loud it is.
    pub volume_wheel: bool,
    /// How large the user made the page, in percent; 0 is its own size.
    pub zoom: u16,
    /// Hide feeds and recommendations (sites with a ready rule).
    pub focus: bool,
    /// Always draw the site dark.
    pub dark: bool,
    /// The user's own style sheet and script for this site.
    pub css: String,
    pub js: String,
}

impl SitePrefs {
    fn is_empty(&self) -> bool {
        self.hidden.is_empty() && self.font_scale == 0 && self.font.is_empty() && self.video_speed == 0 && self.video_quality.is_empty() && self.zoom == 0 && !self.volume_wheel && !self.focus && !self.dark && self.css.is_empty() && self.js.is_empty()
    }
}

/// The key a page's preferences are stored under: its host without `www.`.
pub fn host_key(url: &str) -> Option<String> {
    let url = url::Url::parse(url).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    Some(host.strip_prefix("www.").map(str::to_string).unwrap_or(host))
}

/// Feeds, recommendations and trend boxes, by site: what "plain focus" hides.
const FOCUS: &[(&str, &[&str])] = &[
    (
        "youtube.com",
        &[
            r#"ytd-browse[page-subtype="home"] #contents"#,
            "#related",
            "ytd-rich-shelf-renderer[is-shorts]",
            "ytd-reel-shelf-renderer",
            ".ytp-endscreen-content",
            ".ytp-ce-element",
        ],
    ),
    ("x.com", &[r#"[data-testid="sidebarColumn"]"#, r#"[data-testid="UserCell"]"#]),
    ("twitter.com", &[r#"[data-testid="sidebarColumn"]"#, r#"[data-testid="UserCell"]"#]),
    ("reddit.com", &["#right-sidebar-container", r#"faceplate-tracker[source="recommendation"]"#, "shreddit-gallery-carousel"]),
    ("facebook.com", &[r#"[role="feed"]"#, r#"[role="complementary"]"#]),
    ("linkedin.com", &[".scaffold-finite-scroll", ".scaffold-layout__aside"]),
];

/// The ready focus rule of a site, empty when there is none.
pub fn focus_selectors(host: &str) -> &'static [&'static str] {
    FOCUS
        .iter()
        .find(|(site, _)| host == *site || host.strip_suffix(site).is_some_and(|rest| rest.ends_with('.')))
        .map_or(&[], |(_, selectors)| selectors)
}

/// What a page of the site is given: the focus rule joins the hidden elements, and the
/// user's script stays in the shell (it runs once the page has loaded).
pub fn for_page(mut prefs: SitePrefs, focus_as: &str) -> SitePrefs {
    if prefs.focus {
        prefs.hidden.extend(focus_selectors(focus_as).iter().map(|s| s.to_string()));
    }
    prefs.js.clear();
    prefs
}

/// The user's script, wrapped so that it only runs on the site it was written for.
pub fn script(prefs: &SitePrefs) -> Option<String> {
    if prefs.js.is_empty() {
        return None;
    }
    let host = serde_json::to_string(&prefs.host).ok()?;
    Some(format!("(() => {{ if (location.hostname.replace(/^www./, '').toLowerCase() !== {host}) return;
{}
}})();", prefs.js))
}

pub fn prefs(data: &VaultData, host: &str) -> SitePrefs {
    data.sites.iter().find(|s| s.host == host).cloned().unwrap_or_else(|| SitePrefs { host: host.into(), ..Default::default() })
}

/// A selector that can only select: nothing that could close the style rule it is put in.
fn safe_selector(selector: &str) -> bool {
    !selector.trim().is_empty()
        && selector.chars().count() <= MAX_SELECTOR_CHARS
        && !selector.chars().any(|c| matches!(c, '{' | '}' | '<' | ';' | '@') || c.is_control())
}

/// The user no longer wants sizes remembered: a site known for nothing else leaves the vault too.
pub fn forget_zooms(data: &mut VaultData) {
    data.sites.iter_mut().for_each(|s| s.zoom = 0);
    data.sites.retain(|s| !s.is_empty());
}

/// Replace the preferences of `url`'s site; an empty record is removed.
pub fn update(data: &mut VaultData, url: &str, change: impl FnOnce(&mut SitePrefs)) -> Result<SitePrefs> {
    let host = host_key(url).ok_or(Error::InvalidInput("not a web page"))?;
    let mut next = prefs(data, &host);
    change(&mut next);
    next.host = host.clone();
    next.hidden.retain(|s| safe_selector(s));
    next.hidden.dedup();
    next.hidden.truncate(MAX_HIDDEN);
    if next.font_scale != 0 {
        next.font_scale = next.font_scale.clamp(70, 200);
    }
    if !matches!(next.font.as_str(), "" | "serif" | "sans" | "mono") {
        next.font.clear();
    }
    if next.video_speed != 0 {
        next.video_speed = next.video_speed.clamp(25, 400);
    }
    if next.zoom != 0 {
        next.zoom = next.zoom.clamp(25, 500);
    }
    if next.video_quality.len() > 16 || !next.video_quality.bytes().all(|b| b.is_ascii_alphanumeric()) {
        next.video_quality.clear();
    }
    if next.css.chars().count() > MAX_RULE_CHARS || next.js.chars().count() > MAX_RULE_CHARS {
        return Err(Error::InvalidInput("the rule is too long"));
    }
    if next.css.trim().is_empty() {
        next.css.clear();
    }
    if next.js.trim().is_empty() {
        next.js.clear();
    }
    data.sites.retain(|s| s.host != host);
    if !next.is_empty() {
        data.sites.insert(0, next.clone());
        data.sites.truncate(MAX_SITES);
    }
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_gets_the_focus_rule_but_never_the_script_in_its_settings() {
        let stored = SitePrefs { host: "m.youtube.com".into(), hidden: vec!["#mine".into()], focus: true, js: "alert(1)".into(), ..Default::default() };
        let seen = for_page(stored.clone(), &stored.host);
        assert_eq!(seen.hidden[0], "#mine");
        assert!(seen.hidden.iter().any(|s| s == "#related"));
        assert!(seen.js.is_empty());
        assert!(focus_selectors("notyoutube.com").is_empty());
        assert!(focus_selectors("youtube.com.evil.example").is_empty());
        assert!(FOCUS.iter().all(|(_, all)| all.iter().all(|s| safe_selector(s))));
        assert_eq!(for_page(SitePrefs { focus: false, ..stored.clone() }, "youtube.com").hidden, ["#mine"]);
        let run = script(&stored).unwrap();
        assert!(run.contains("\"m.youtube.com\") return;") && run.contains("
alert(1)
"));
        assert!(script(&SitePrefs::default()).is_none());
    }

    #[test]
    fn own_rules_are_kept_until_emptied_and_never_cut_silently() {
        let mut data = VaultData::default();
        let url = "https://a.example/";
        let saved = update(&mut data, url, |p| {
            (p.focus, p.dark) = (true, true);
            p.css = "body { color: red }".into();
            p.js = "  
 ".into();
        })
        .unwrap();
        assert!(saved.js.is_empty(), "blank is nothing");
        assert_eq!(prefs(&data, "a.example"), saved);
        assert!(update(&mut data, url, |p| p.js = "x".repeat(MAX_RULE_CHARS + 1)).is_err());
        assert_eq!(prefs(&data, "a.example"), saved, "a refused change leaves the rest");
        update(&mut data, url, |p| *p = SitePrefs::default()).unwrap();
        assert!(data.sites.is_empty());
    }

    #[test]
    fn preferences_are_per_site_validated_and_removed_when_empty() {
        let mut data = VaultData::default();
        let url = "https://www.Example.com/a";
        let saved = update(&mut data, url, |p| {
            p.hidden = vec!["#promo".into(), "a{}body".into(), "</style>".into(), "#promo".into()];
            p.font_scale = 900;
            p.font = "comic".into();
            p.video_speed = 150;
            p.video_quality = "hd1080\"".into();
        })
        .unwrap();
        assert_eq!(saved.host, "example.com");
        assert_eq!(saved.hidden, ["#promo"]);
        assert_eq!((saved.font_scale, saved.font.as_str(), saved.video_speed, saved.video_quality.as_str()), (200, "", 150, ""));
        assert_eq!(prefs(&data, "example.com"), saved);
        update(&mut data, url, |p| *p = SitePrefs::default()).unwrap();
        assert!(data.sites.is_empty());
        assert!(update(&mut data, "file:///c:/x", |_| {}).is_err());
    }

    #[test]
    fn a_size_is_remembered_until_it_is_the_pages_own_or_no_longer_wanted() {
        let mut data = VaultData::default();
        update(&mut data, "https://www.a.example/x", |p| p.zoom = 125).unwrap();
        update(&mut data, "https://b.example/", |p| (p.zoom, p.dark) = (9000, true)).unwrap();
        assert_eq!((prefs(&data, "a.example").zoom, prefs(&data, "b.example").zoom), (125, 500));
        update(&mut data, "https://a.example/", |p| p.zoom = 0).unwrap();
        assert!(!data.sites.iter().any(|s| s.host == "a.example"), "nothing is left of a site at its own size");
        forget_zooms(&mut data);
        assert_eq!(data.sites.iter().map(|s| (s.host.as_str(), s.zoom, s.dark)).collect::<Vec<_>>(), [("b.example", 0, true)]);
    }
}
