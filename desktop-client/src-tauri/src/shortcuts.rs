//! Browser keyboard shortcuts that must also work while a website has focus.
//!
//! The same names are used by the UI (`shared-ui/src/lib/shortcuts.ts`), by the
//! WebView2 accelerator hook and by the page-script fallback on other engines.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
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
        (b'H', false) => Some(History),
        (b'J', false) => Some(Downloads),
        (b'K', false) => Some(Palette),
        (b'X', true) => Some(Ghost),
        _ => None,
    }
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
    fn wire_names_round_trip() {
        for s in [NewTab, NewPrivateTab, PrevTab, FocusAddress, Palette, Ghost] {
            let name = serde_json::to_value(s).unwrap();
            assert_eq!(Shortcut::parse(name.as_str().unwrap()), Some(s));
        }
        assert_eq!(Shortcut::parse("new_private_tab"), Some(NewPrivateTab));
        assert_eq!(Shortcut::parse("format_disk"), None);
    }
}
