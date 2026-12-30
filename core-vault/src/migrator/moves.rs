//! How the interface moves, where the four words of [`Motion`](super::Motion) are not enough, and looks kept by name.
//! An older KUZGUN leaves both out and still opens the vault: `Theme::motion` always holds the nearest of its words.

use super::Theme;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

const PROFILES: [&str; 4] = ["", "system", "fast", "custom"];
const MOST_LOOKS: usize = 8;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Moves {
    /// "system", "fast" or "custom", while `motion` is "balanced"; empty: `motion` says it all.
    pub profile: String,
    /// The user's own, in percent of the balanced one: how fast, how far, how much what was dragged swings, how much light follows the pointer.
    pub speed: u8,
    pub distance: u8,
    pub spring: u8,
    pub light: u8,
    /// Tabs slide to their places; panels and menus come and go; a passing light shows where one came back to.
    pub tabs: bool,
    pub panels: bool,
    pub trace: bool,
    /// How dark it gets behind a window, in percent of what is drawn for it.
    pub veil: u8,
}

impl Default for Moves {
    fn default() -> Self {
        Self { profile: "system".into(), speed: 100, distance: 100, spring: 0, light: 100, tabs: true, panels: true, trace: true, veil: 100 }
    }
}

impl Moves {
    pub(super) fn validated(mut self) -> Moves {
        if !PROFILES.contains(&self.profile.as_str()) {
            self.profile = "system".into();
        }
        self.speed = self.speed.clamp(50, 200);
        self.distance = self.distance.min(200);
        self.spring = self.spring.min(100);
        self.light = self.light.min(100);
        self.veil = self.veil.clamp(50, 150);
        self
    }
}

/// A look the user kept under a name of their own.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SavedLook {
    pub name: String,
    pub theme: Theme,
}

/// An arrangement of the window the user kept: bars, buttons and widths, and nothing about pages, tabs or accounts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedLayout {
    pub name: String,
    pub show_status_bar: bool,
    pub compact_bar: bool,
    pub bookmarks_bar: bool,
    pub vertical_tabs: bool,
    pub group_tabs: bool,
    pub density: super::Density,
    pub toolbar: Vec<String>,
    pub tab_width: u16,
    pub rail_width: u16,
    pub panel_width: u16,
}

fn name_of(name: &str) -> Result<String> {
    let name: String = name.trim().chars().filter(|c| !c.is_control()).take(40).collect();
    if name.is_empty() {
        return Err(Error::InvalidInput("a saved look needs a name"));
    }
    Ok(name)
}

pub(super) fn layouts(all: Vec<SavedLayout>) -> Result<Vec<SavedLayout>> {
    if all.len() > MOST_LOOKS {
        return Err(Error::InvalidInput("too many saved layouts"));
    }
    all.into_iter()
        .map(|l| {
            Ok(SavedLayout {
                name: name_of(&l.name)?,
                toolbar: super::settings::action_ids(l.toolbar, 0, 8)?,
                tab_width: l.tab_width.clamp(120, 320),
                rail_width: l.rail_width.clamp(160, 400),
                panel_width: l.panel_width.clamp(320, 640),
                ..l
            })
        })
        .collect()
}

pub(super) fn looks(all: Vec<SavedLook>) -> Result<Vec<SavedLook>> {
    if all.len() > MOST_LOOKS {
        return Err(Error::InvalidInput("too many saved looks"));
    }
    all.into_iter()
        .map(|look| {
            Ok(SavedLook { name: name_of(&look.name)?, theme: look.theme.validated()? })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::migrator::Motion;

    #[test]
    fn numbers_come_into_range_and_an_unknown_profile_is_the_systems() {
        let wild = Moves { profile: "script".into(), speed: 0, distance: 255, spring: 255, light: 255, veil: 0, ..Moves::default() };
        let tame = wild.validated();
        assert_eq!((tame.profile.as_str(), tame.speed, tame.distance, tame.spring, tame.light, tame.veil), ("system", 50, 200, 100, 100, 50));
    }

    #[test]
    fn a_theme_without_them_moves_as_before() {
        let theme: Theme = serde_json::from_value(serde_json::json!({ "motion": "expressive" })).unwrap();
        assert_eq!((theme.motion, theme.moves), (Motion::Expressive, Moves::default()));
    }

    #[test]
    fn a_saved_layout_comes_into_range() {
        let wild = serde_json::json!([{ "name": " Ders ", "show_status_bar": true, "compact_bar": false, "bookmarks_bar": false, "vertical_tabs": true,
            "group_tabs": false, "density": "roomy", "toolbar": ["lock"], "tab_width": 9, "rail_width": 9000, "panel_width": 1 }]);
        let tame = layouts(serde_json::from_value(wild).unwrap()).unwrap();
        assert_eq!((tame[0].name.as_str(), tame[0].tab_width, tame[0].rail_width, tame[0].panel_width), ("Ders", 120, 400, 320));
    }

    #[test]
    fn looks_need_a_name_and_a_whole_theme() {
        let look = |name: &str| SavedLook { name: name.into(), theme: Theme::default() };
        assert_eq!(looks(vec![look("  Gece\u{7} ")]).unwrap()[0].name, "Gece");
        assert!(looks(vec![look("  ")]).is_err());
        assert!(looks(vec![look("a"); 9]).is_err());
        let bad = SavedLook { name: "a".into(), theme: Theme { accent: "url(x)".into(), ..Theme::default() } };
        assert!(looks(vec![bad]).is_err());
    }
}
