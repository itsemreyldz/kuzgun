use super::*;

/// A data folder in which 2.x has been used.
fn used_folder() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(core_vault::storage::SLOT_A_FILE), b"x").unwrap();
    dir
}

#[test]
fn the_window_is_painted_in_the_colour_the_interface_will_have() {
    let new = tempfile::tempdir().unwrap();
    assert_eq!(look(new.path()).ground(true), Color(0xF5, 0xF6, 0xF8, 255));
    assert_eq!(look(new.path()).ground(false), Color(0x17, 0x18, 0x1B, 255));
    let old = used_folder();
    assert_eq!(look(old.path()).ground(true), Color(255, 255, 255, 255), "2.x keeps its own look");
    assert_eq!(look(old.path()).ground(false), Color(9, 9, 11, 255));
    std::fs::write(old.path().join(LOOK), "rose_quartz ocean #FEF2F4 #041D26").unwrap();
    assert_eq!(look(old.path()).ground(false), Color(4, 0x1D, 0x26, 255));
}

#[test]
fn a_look_file_that_is_not_ours_is_ignored_and_never_reaches_the_script() {
    for bad in ["", "a b", "a b #fff #000000", "a b #FFFFFF #00000g", "a'b c #FFFFFF #000000", "</script> c #FFFFFF #000000", "a b #FFFFFF #000000 more", "abcdefghijklmnopq b #FFFFFF #000000"] {
        assert_eq!(Look::parse(bad), None, "{bad:?}");
    }
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join(LOOK), "x';alert(1)// b #FFFFFF #000000").unwrap();
    assert_eq!(startup_script(dir.path()), "window.__KZ_START__ = { mode: 'system', light: 'porcelain', dark: 'graphite' };");
}

#[test]
fn a_fixed_look_ignores_the_system_and_system_follows_it() {
    assert!(shows_light(Mode::Light, false));
    assert!(!shows_light(Mode::Obsidian, true));
    assert!(shows_light(Mode::System, true));
    assert!(!shows_light(Mode::System, false));
}

#[test]
fn the_choice_is_kept_beside_the_vault_for_the_next_start() {
    assert_eq!(read(tempfile::tempdir().unwrap().path()), Mode::System, "a new computer follows Windows");
    let dir = used_folder();
    assert_eq!(read(dir.path()), Mode::Obsidian, "nothing kept: the look 2.0.0 had");
    for mode in [Mode::Light, Mode::System, Mode::Obsidian] {
        remember(dir.path(), mode);
        assert_eq!(read(dir.path()), mode);
    }
}

#[test]
fn a_damaged_marker_gives_the_default_not_an_error() {
    let dir = used_folder();
    std::fs::write(dir.path().join(MARKER), b"\xff\xfe nonsense").unwrap();
    assert_eq!(read(dir.path()), Mode::Obsidian);
}

#[test]
fn the_names_are_the_ones_the_vault_uses() {
    assert_eq!(Mode::parse("light"), Some(Mode::Light));
    assert_eq!(Mode::parse("obsidian"), Some(Mode::Obsidian));
    assert_eq!(Mode::parse("system"), Some(Mode::System));
    assert_eq!(Mode::parse("Light"), None);
    assert_eq!(Mode::parse(""), None);
}

#[test]
fn an_unchanged_choice_does_not_touch_the_disk() {
    let dir = tempfile::tempdir().unwrap();
    remember(dir.path(), Mode::Light);
    let before = std::fs::metadata(dir.path().join(MARKER)).unwrap().modified().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(30));
    remember(dir.path(), Mode::Light);
    assert_eq!(std::fs::metadata(dir.path().join(MARKER)).unwrap().modified().unwrap(), before);
}

#[test]
fn sites_are_asked_for_light_only_by_a_light_window_that_does_not_darken_them() {
    assert!(sites_prefer_light(true, false));
    assert!(!sites_prefer_light(true, true));
    assert!(!sites_prefer_light(false, false));
    assert!(!sites_prefer_light(false, true));
}
