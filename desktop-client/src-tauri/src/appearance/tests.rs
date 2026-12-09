use super::*;

#[test]
fn the_window_is_painted_in_the_colour_the_interface_will_have() {
    assert_eq!(background(true), tauri::window::Color(255, 255, 255, 255));
    assert_eq!(background(false), tauri::window::Color(9, 9, 11, 255));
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
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(read(dir.path()), Mode::Obsidian, "nothing kept: the look 2.0.0 had");
    for mode in [Mode::Light, Mode::System, Mode::Obsidian] {
        remember(dir.path(), mode);
        assert_eq!(read(dir.path()), mode);
    }
}

#[test]
fn a_damaged_marker_gives_the_default_not_an_error() {
    let dir = tempfile::tempdir().unwrap();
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
