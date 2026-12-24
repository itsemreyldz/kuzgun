//! Which keys the user may give to what. The shell matches shortcuts and the page
//! script matches single keys; both take only what passes here.

use std::collections::BTreeMap;

/// Keyboard mode: the single keys that act outside text fields, and their defaults.
pub const SINGLE: [(&str, &str); 11] = [
    ("hints", "f"),
    ("tab_left", "q"),
    ("tab_right", "e"),
    ("new_tab", "t"),
    ("close_tab", "x"),
    ("reload", "r"),
    ("back", "h"),
    ("forward", "l"),
    ("scroll_down", "j"),
    ("scroll_up", "k"),
    ("focus_address", "o"),
];

fn single_ok(key: &str) -> bool {
    key.len() == 1 && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

/// Key → action. A key the user gave away leaves its default owner without one.
pub fn single_keys(custom: &BTreeMap<String, String>) -> BTreeMap<String, &'static str> {
    let chosen = |action: &str| custom.get(action).filter(|k| single_ok(k));
    let mut map = BTreeMap::new();
    for (action, default) in SINGLE {
        if chosen(action).is_none() {
            map.insert(default.to_string(), action);
        }
    }
    for (action, _) in SINGLE {
        if let Some(key) = chosen(action) {
            map.insert(key.clone(), action);
        }
    }
    map
}

/// Whether `combo` (`ctrl+shift+e`, `alt+f`, `f6`) may be a browser shortcut.
pub fn combo_ok(combo: &str) -> bool {
    let (mods, key) = match combo.rsplit_once('+') {
        Some((mods, key)) => (mods, key),
        None => ("", combo),
    };
    if !matches!(mods, "" | "ctrl" | "ctrl+shift" | "alt" | "alt+shift" | "shift") {
        return false;
    }
    let function = key.strip_prefix('f').and_then(|n| n.parse::<u8>().ok().filter(|v| (1..=12).contains(v) && v.to_string() == n)).is_some();
    if !(function || key == "tab" || single_ok(key)) {
        return false;
    }
    // A plain or shifted key is typing.
    if !function && matches!(mods, "" | "shift") {
        return false;
    }
    let digit = key.len() == 1 && key.bytes().all(|b| b.is_ascii_digit());
    // Editing, the window, and Alt+Shift+1…9 (macros).
    !(matches!(combo, "ctrl+c" | "ctrl+v" | "ctrl+x" | "ctrl+a" | "ctrl+z" | "ctrl+y" | "alt+f4" | "alt+tab") || (mods == "alt+shift" && digit))
}

/// The quick bar's keys work in every program, and are kept beside the other shortcuts under this name.
pub const LAUNCHER: &str = "launcher";
pub const LAUNCHER_DEFAULT: &str = "alt+space";

/// Whether `combo` may be taken from every other program while KUZGUN runs. Ctrl or Alt with a
/// letter is copying, saving or a menu elsewhere, and Ctrl+Alt with one is AltGr, which types.
pub fn launcher_ok(combo: &str) -> bool {
    let Some((mods, key)) = combo.rsplit_once('+') else { return false };
    if key == "space" {
        return matches!(mods, "alt" | "alt+shift" | "ctrl+shift" | "ctrl+alt");
    }
    if key.len() > 1 {
        return key != "f4" && key != "tab" && combo_ok(&format!("ctrl+{key}")) && matches!(mods, "alt" | "alt+shift" | "ctrl" | "ctrl+shift" | "ctrl+alt");
    }
    matches!(mods, "ctrl+shift" | "alt+shift") && combo_ok(combo)
}

/// The quick bar's keys: the user's choice, or the default.
pub fn launcher_keys(custom: &BTreeMap<String, String>) -> &str {
    custom.get(LAUNCHER).map(String::as_str).filter(|combo| launcher_ok(combo)).unwrap_or(LAUNCHER_DEFAULT)
}

#[cfg(test)]
mod tests;
