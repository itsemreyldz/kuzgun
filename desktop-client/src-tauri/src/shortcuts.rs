//! Browser keyboard shortcuts that must also work while a website has focus.
//!
//! The same names are used by the UI (`shared-ui/src/lib/shortcuts.ts`), by the
//! WebView2 accelerator hook and by the page-script fallback on other engines.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::RwLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Shortcut {
    NewTab,
    ReopenTab,
    NewPrivateTab,
    CloseTab,
    NextTab,
    PrevTab,
    FocusAddress,
    Reload,
    Bookmark,
    Bookmarks,
    BookmarksBar,
    /// Only the page: the tools are put away, or come back.
    Calm,
    History,
    Downloads,
    Palette,
    Ghost,
    ForceDark,
    ReadArea,
    QrCode,
    Reading,
    Macro1,
    Macro2,
    Macro3,
    Macro4,
    Macro5,
    Macro6,
    Macro7,
    Macro8,
    Macro9,
    /// Keyboard mode’s tab switching: at once, without the switcher.
    TabLeft,
    TabRight,
}

const VK_TAB: u32 = 0x09;
const VK_F5: u32 = 0x74;

/// Map a Windows virtual-key code plus modifiers to a shortcut. AltGr arrives
/// as Ctrl+Alt (used to type `@`, `€`, … on Turkish keyboards), so Alt only
/// matches on its own.
pub fn from_key(vk: u32, ctrl: bool, shift: bool, alt: bool) -> Option<Shortcut> {
    use Shortcut::*;
    if alt && shift && !ctrl {
        const MACROS: [Shortcut; 9] = [Macro1, Macro2, Macro3, Macro4, Macro5, Macro6, Macro7, Macro8, Macro9];
        return vk.checked_sub(u32::from(b'1')).and_then(|i| MACROS.get(i as usize).copied());
    }
    if alt {
        if ctrl || shift {
            return None;
        }
        return match u8::try_from(vk).ok()? {
            b'D' => Some(ForceDark),
            b'S' => Some(ReadArea),
            b'Q' => Some(QrCode),
            b'R' => Some(Reading),
            _ => None,
        };
    }
    if vk == VK_F5 {
        return (!shift || ctrl).then_some(Reload);
    }
    if !ctrl {
        return None;
    }
    if vk == VK_TAB {
        return Some(if shift { PrevTab } else { NextTab });
    }
    let key = u8::try_from(vk).ok()?;
    match (key, shift) {
        (b'T', false) => Some(NewTab),
        (b'T', true) => Some(ReopenTab),
        (b'N', true) => Some(NewPrivateTab),
        (b'W', false) => Some(CloseTab),
        (b'L', false) => Some(FocusAddress),
        (b'R', _) => Some(Reload),
        (b'D', false) => Some(Bookmark),
        (b'B', false) => Some(Bookmarks),
        (b'B', true) => Some(BookmarksBar),
        (b'F', true) => Some(Calm),
        (b'H', false) => Some(History),
        (b'J', false) => Some(Downloads),
        (b'K', false) => Some(Palette),
        (b'X', true) => Some(Ghost),
        _ => None,
    }
}

/// What a key press means once the user's own choices are counted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pressed {
    Run(Shortcut),
    /// A default that was given other keys: it does nothing, here or in the page.
    Swallow,
    Pass,
}

/// Shortcut → combination, as the open vault has it.
static CHOSEN: RwLock<BTreeMap<Shortcut, String>> = RwLock::new(BTreeMap::new());

/// Take the user's choices (an empty map restores the defaults).
pub fn choose(custom: &BTreeMap<String, String>) {
    let usable = custom
        .iter()
        .filter(|(_, combo)| core_vault::keymap::combo_ok(combo))
        .filter_map(|(name, combo)| Some((Shortcut::parse(name)?, combo.clone())))
        .collect();
    *CHOSEN.write().unwrap_or_else(std::sync::PoisonError::into_inner) = usable;
}

/// `ctrl+shift+e`, for the keys a shortcut can use.
fn combo(vk: u32, ctrl: bool, shift: bool, alt: bool) -> Option<String> {
    let key = match vk {
        VK_TAB => "tab".to_string(),
        0x70..=0x7B => format!("f{}", vk - 0x6F),
        _ => char::from(u8::try_from(vk).ok().filter(u8::is_ascii_alphanumeric)?.to_ascii_lowercase()).to_string(),
    };
    let mods = [(ctrl, "ctrl+"), (alt, "alt+"), (shift, "shift+")];
    Some(mods.iter().filter(|(held, _)| *held).map(|(_, name)| *name).chain([key.as_str()]).collect())
}

fn read(chosen: &BTreeMap<Shortcut, String>, vk: u32, ctrl: bool, shift: bool, alt: bool) -> Pressed {
    let default = from_key(vk, ctrl, shift, alt);
    // AltGr arrives as Ctrl+Alt: that is typing.
    if let Some(pressed) = (!(ctrl && alt)).then(|| combo(vk, ctrl, shift, alt)).flatten() {
        if let Some((action, _)) = chosen.iter().find(|(_, keys)| **keys == pressed) {
            return Pressed::Run(*action);
        }
    }
    match default {
        Some(action) if chosen.contains_key(&action) => Pressed::Swallow,
        Some(action) => Pressed::Run(action),
        None => Pressed::Pass,
    }
}

pub fn pressed(vk: u32, ctrl: bool, shift: bool, alt: bool) -> Pressed {
    read(&CHOSEN.read().unwrap_or_else(std::sync::PoisonError::into_inner), vk, ctrl, shift, alt)
}

impl Shortcut {
    /// Parse the wire name sent by the page-script fallback.
    pub fn parse(name: &str) -> Option<Self> {
        serde_json::from_value(serde_json::Value::String(name.to_string())).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Shortcut::*;

    #[test]
    fn every_required_combination_is_mapped() {
        let k = |c: u8| u32::from(c);
        let ctrl = |vk| from_key(vk, true, false, false);
        let ctrl_shift = |vk| from_key(vk, true, true, false);
        assert_eq!(ctrl(k(b'T')), Some(NewTab));
        assert_eq!(ctrl_shift(k(b'N')), Some(NewPrivateTab));
        assert_eq!(ctrl(k(b'W')), Some(CloseTab));
        assert_eq!(ctrl(VK_TAB), Some(NextTab));
        assert_eq!(ctrl_shift(VK_TAB), Some(PrevTab));
        assert_eq!(ctrl(k(b'L')), Some(FocusAddress));
        assert_eq!(ctrl(k(b'R')), Some(Reload));
        assert_eq!(from_key(VK_F5, false, false, false), Some(Reload));
        assert_eq!(ctrl(k(b'D')), Some(Bookmark));
        assert_eq!(ctrl(k(b'B')), Some(Bookmarks));
        assert_eq!(ctrl_shift(k(b'B')), Some(BookmarksBar));
        assert_eq!(ctrl_shift(k(b'F')), Some(Calm));
        assert_eq!(ctrl(k(b'H')), Some(History));
        assert_eq!(ctrl(k(b'J')), Some(Downloads));
        assert_eq!(ctrl(k(b'K')), Some(Palette));
        assert_eq!(ctrl_shift(k(b'X')), Some(Ghost));
    }

    #[test]
    fn plain_typing_altgr_and_page_shortcuts_are_left_alone() {
        assert_eq!(from_key(u32::from(b'T'), false, false, false), None);
        assert_eq!(from_key(u32::from(b'Q'), true, false, true), None, "AltGr+Q types @");
        for c in *b"CVXAFPSZ" {
            assert_eq!(from_key(u32::from(c), true, false, false), None, "{}", c as char);
        }
        assert_eq!(from_key(0x1_0054, true, false, false), None);
    }

    #[test]
    fn alt_alone_opens_the_page_tools() {
        let alt = |c: u8| from_key(u32::from(c), false, false, true);
        assert_eq!((alt(b'D'), alt(b'S'), alt(b'Q')), (Some(ForceDark), Some(ReadArea), Some(QrCode)));
        assert_eq!(alt(b'R'), Some(Reading));
        assert_eq!(alt(b'F'), None);
        assert_eq!(from_key(u32::from(b'D'), false, true, true), None);
        assert_eq!(from_key(u32::from(b'S'), true, false, true), None);
    }

    #[test]
    fn a_reassigned_shortcut_moves_and_its_default_goes_quiet() {
        let chosen = BTreeMap::from([(NewTab, "ctrl+e".to_string()), (Reading, "f6".to_string())]);
        let key = |c: u8| u32::from(c);
        assert_eq!(read(&chosen, key(b'E'), true, false, false), Pressed::Run(NewTab));
        assert_eq!(read(&chosen, key(b'T'), true, false, false), Pressed::Swallow);
        assert_eq!(read(&chosen, 0x75, false, false, false), Pressed::Run(Reading));
        assert_eq!(read(&chosen, key(b'R'), false, false, true), Pressed::Swallow);
        assert_eq!(read(&chosen, key(b'W'), true, false, false), Pressed::Run(CloseTab));
        assert_eq!(read(&chosen, key(b'E'), true, false, true), Pressed::Pass, "AltGr+E types €");
        assert_eq!(read(&chosen, key(b'E'), false, false, false), Pressed::Pass);
        let shifted = BTreeMap::from([(Reading, "alt+shift+g".to_string())]);
        assert_eq!(read(&shifted, key(b'G'), false, true, true), Pressed::Run(Reading));
    }

    #[test]
    fn wire_names_round_trip() {
        for s in [NewTab, NewPrivateTab, PrevTab, FocusAddress, Palette, Ghost] {
            let name = serde_json::to_value(s).unwrap();
            assert_eq!(Shortcut::parse(name.as_str().unwrap()), Some(s));
        }
        assert_eq!(Shortcut::parse("new_private_tab"), Some(NewPrivateTab));
        assert_eq!(Shortcut::parse("format_disk"), None);
    }
}
