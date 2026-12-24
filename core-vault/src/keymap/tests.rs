use super::*;

#[test]
fn a_shortcut_needs_one_of_ctrl_or_alt_or_a_function_key() {
    for good in ["ctrl+e", "ctrl+shift+1", "alt+f", "f6", "shift+f2", "ctrl+tab"] {
        assert!(combo_ok(good), "{good}");
    }
    for bad in ["e", "shift+e", "ctrl+alt+e", "ctrl+", "ctrl+ee", "f13", "e+ctrl", "meta+e", "CTRL+E", ""] {
        assert!(!combo_ok(bad), "{bad}");
    }
}

#[test]
fn editing_and_window_keys_cannot_be_taken() {
    for taken in ["ctrl+c", "ctrl+v", "ctrl+x", "ctrl+a", "ctrl+z", "ctrl+y", "alt+f4", "alt+tab", "alt+shift+3"] {
        assert!(!combo_ok(taken), "{taken}");
    }
    assert!(combo_ok("ctrl+shift+x"), "the panic screen's own default");
}

#[test]
fn single_keys_start_from_the_defaults_and_follow_the_user() {
    let map = single_keys(&BTreeMap::new());
    assert_eq!(map["f"], "hints");
    assert_eq!(map["e"], "tab_right");
    assert_eq!(map.len(), SINGLE.len());

    let custom = BTreeMap::from([("tab_right".to_string(), "n".to_string()), ("hints".to_string(), "??".to_string()), ("format_disk".to_string(), "z".to_string())]);
    let map = single_keys(&custom);
    assert_eq!(map["n"], "tab_right");
    assert!(!map.contains_key("e") && !map.contains_key("z"));
    assert_eq!(map["f"], "hints", "an impossible choice is ignored");
}

#[test]
fn a_chosen_key_wins_over_another_actions_default() {
    let custom = BTreeMap::from([("tab_right".to_string(), "f".to_string())]);
    let map = single_keys(&custom);
    assert_eq!(map["f"], "tab_right");
    assert!(!map.values().any(|a| *a == "hints"));
}

#[test]
fn the_quick_bar_never_takes_keys_other_programs_live_on() {
    for good in ["alt+space", "alt+shift+space", "ctrl+shift+space", "ctrl+alt+space", "ctrl+shift+k", "alt+shift+k", "ctrl+f9", "alt+f9"] {
        assert!(launcher_ok(good), "{good}");
    }
    for bad in ["space", "shift+space", "ctrl+space", "ctrl+k", "alt+k", "ctrl+alt+k", "f9", "shift+f9", "alt+f4", "ctrl+f4", "ctrl+tab", "alt+shift+3", "ctrl+ab", "ctrl+", ""] {
        assert!(!launcher_ok(bad), "{bad}");
    }
    let chosen = |keys: &str| BTreeMap::from([(LAUNCHER.to_string(), keys.to_string())]);
    assert_eq!(launcher_keys(&BTreeMap::new()), "alt+space");
    assert_eq!(launcher_keys(&chosen("ctrl+shift+k")), "ctrl+shift+k");
    assert_eq!(launcher_keys(&chosen("ctrl+c")), "alt+space", "an impossible choice is ignored");
}
