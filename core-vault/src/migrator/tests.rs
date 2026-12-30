use super::*;
use super::steps::MIGRATIONS;

/// The mobile clients save the whole of `Settings` and `Theme`: a key they do not
/// know would silently go back to its default.
#[test]
fn the_mobile_models_mirror_every_setting() {
    let android = include_str!("../../../android-client/app/src/main/java/com/kuzgun/browser/model/VaultModels.kt");
    let ios = include_str!("../../../ios-client/Sources/KuzgunLogic/VaultModels.swift");
    let settings = serde_json::to_value(Settings::default()).unwrap();
    let theme = serde_json::to_value(Theme::default()).unwrap();
    let scene = theme["atmosphere"].as_object().unwrap();
    let moves = theme["moves"].as_object().unwrap();
    for key in settings.as_object().unwrap().keys().chain(theme.as_object().unwrap().keys()).chain(scene.keys()).chain(moves.keys()) {
        let camel = key.split('_').enumerate().fold(String::new(), |mut out, (i, word)| {
            let mut chars = word.chars();
            match chars.next() {
                Some(first) if i > 0 => out.extend(first.to_uppercase().chain(chars)),
                _ => out.push_str(word),
            }
            out
        });
        assert!(android.contains(&format!("val {camel}:")), "Android lacks {key}");
        assert!(ios.contains(&format!("var {camel}:")) || ios.contains(&format!("var {camel} =")), "iOS lacks {key}");
    }
}

fn v1() -> Value {
    json!({
        "schema_version": 1,
        "settings": { "auto_update": false, "shield_enabled": true },
        "theme_accent": "#112233",
        "bookmarks": [
            { "title": "Örnek Site", "url": "https://ornek.com.tr/" },
            { "title": "Örnek Site", "url": "https://ornek.com.tr/" },
            { "title": "no url" },
            { "title": "B", "url": "https://b.example/" }
        ],
        "filter_serial": 9
    })
}

#[test]
fn v1_is_upgraded_field_by_field() {
    let m = migrate(v1()).unwrap();
    assert!(m.changed);
    assert_eq!(m.from_version, 1);
    let d = m.data;
    assert_eq!(d.schema_version, CURRENT_SCHEMA);
    assert!(!d.settings.auto_update, "existing settings are preserved");
    assert!(d.settings.shield_enabled);
    assert!(d.settings.block_third_party_cookies);
    assert!(d.settings.fingerprint_guard);
    assert_eq!(d.settings.ghost_decoy, DecoyKind::News);
    assert_eq!(d.theme.accent, "#112233");
    assert_eq!(d.theme.ghost_accent, "#E11D48", "a customised accent survives; the alert colour follows the factory default");
    assert_eq!(d.filter_serial, 9);
    assert_eq!(d.bookmarks.len(), 3, "entry without url dropped");
    assert_eq!(d.bookmarks[0].title, "Örnek Site");
    assert_ne!(d.bookmarks[0].id, d.bookmarks[1].id, "duplicate content gets unique ids");
    assert_eq!(d.bookmarks[0].id.len(), 16);
}

#[test]
fn migration_is_deterministic() {
    assert_eq!(migrate(v1()).unwrap(), migrate(v1()).unwrap());
}

fn bars_of_2_x() -> Vec<String> {
    ["passwords", "palette", "clear", "lock"].map(String::from).to_vec()
}

#[test]
fn minimal_v1_payload_gets_defaults() {
    let m = migrate(json!({ "schema_version": 1 })).unwrap();
    // An older vault keeps clearing copied secrets after 30 s, its new tab page and its look; a new one starts with ours.
    let home_hidden = ["clock", "recent", "reading", "spaces"].map(String::from).to_vec();
    let expected = VaultData {
        settings: Settings { clipboard_clear_secs: 30, home_hidden, show_status_bar: true, compact_bar: false, toolbar: bars_of_2_x(), ..Settings::default() },
        whats_new: true,
        theme: Theme { preset: ThemePreset::Onyx, light_preset: ThemePreset::White, mode: ThemeMode::Obsidian, accent: "#10B981".into(), accent_auto: false, wallpaper: Wallpaper::default(), ..Theme::default() },
        ..VaultData::default()
    };
    assert_eq!(m.data, expected);
}

#[test]
fn current_schema_passes_through_unchanged() {
    let data = VaultData::default();
    let m = migrate_bytes(&data.to_bytes().unwrap()).unwrap();
    assert!(!m.changed);
    assert_eq!(m.from_version, CURRENT_SCHEMA);
    assert_eq!(m.data, data);
}

#[test]
fn migrated_output_round_trips_through_bytes() {
    let d = migrate(v1()).unwrap().data;
    let again = migrate_bytes(&d.to_bytes().unwrap()).unwrap();
    assert!(!again.changed);
    assert_eq!(again.data, d);
}

#[test]
fn future_zero_missing_and_malformed_versions_are_rejected() {
    assert!(matches!(migrate(json!({ "schema_version": CURRENT_SCHEMA + 1 })), Err(Error::UnsupportedVersion(v)) if v == CURRENT_SCHEMA + 1));
    assert!(matches!(
        migrate(json!({ "schema_version": 99999999999u64 })),
        Err(Error::UnsupportedVersion(_))
    ));
    for bad in [
        json!({ "schema_version": 0 }),
        json!({}),
        json!({ "schema_version": "2" }),
        json!({ "schema_version": -1 }),
        json!([1, 2, 3]),
        json!(null),
        json!("text"),
    ] {
        assert!(matches!(migrate(bad.clone()), Err(Error::Migration(_))), "{bad}");
    }
    assert!(migrate_bytes(b"not json").is_err());
    assert!(migrate_bytes(b"").is_err());
}

#[test]
fn wrongly_typed_fields_fail_cleanly_instead_of_panicking() {
    let r = migrate(json!({ "schema_version": 2, "bookmarks": "oops" }));
    assert!(matches!(r, Err(Error::Migration(_))));
    let r = migrate(json!({ "schema_version": 1, "bookmarks": 5, "settings": [1] }));
    assert!(r.is_ok(), "v1 junk is normalised away: {r:?}");
}

#[test]
fn v2_gains_library_fields_and_the_new_factory_theme() {
    let v2 = json!({
        "schema_version": 2,
        "settings": { "auto_update": false },
        "theme": { "accent": "#00ffb4", "ghost_accent": "#FF2A5F", "glass_opacity": 0.72 },
        "bookmarks": [{ "id": "a", "title": "A", "url": "https://a.example/", "created_ms": 4 }]
    });
    let m = migrate(v2).unwrap();
    assert_eq!((m.from_version, m.changed), (2, true));
    let d = m.data;
    assert_eq!(d.theme, Theme::default());
    assert_eq!(d.bookmarks[0].folder, "");
    assert!(d.history.is_empty() && d.session.is_empty() && d.folders.is_empty() && d.shield_exceptions.is_empty());
    assert!(!d.settings.auto_update);
    assert!(d.settings.save_history && d.settings.memory_saver && d.settings.preconnect);
    assert_eq!(d.settings.sleep_after_minutes, 15);

    let custom = json!({ "schema_version": 2, "theme": { "accent": "#4CC9FF", "ghost_accent": "#FF2A5F", "glass_opacity": 0.5 } });
    assert_eq!(migrate(custom).unwrap().data.theme.accent, "#4CC9FF");
}

#[test]
fn v3_gains_the_new_switches_with_dpi_off() {
    let v3 = json!({ "schema_version": 3, "settings": { "preconnect": false }, "history": [] });
    let m = migrate(v3).unwrap();
    assert_eq!((m.from_version, m.changed), (3, true));
    let s = m.data.settings;
    assert!(!s.preconnect, "existing settings are preserved");
    assert!(s.search_cockpit && s.cookie_banners && s.youtube_cleaner && s.game_mode_auto);
    assert!(!s.dpi_optimize, "network optimisation is opt-in");
    assert_eq!(m.data.hardware_seed, 0);
}

#[test]
fn v4_gains_an_empty_password_list_and_change_times() {
    let v4 = json!({
        "schema_version": 4,
        "settings": { "preconnect": false },
        "theme": { "accent": "#10B981", "ghost_accent": "#E11D48", "glass_opacity": 0.92 },
        "bookmarks": [{ "id": "a", "title": "A", "url": "https://a.example/", "created_ms": 40 }]
    });
    let d = migrate(v4).unwrap().data;
    assert!(d.passwords.is_empty() && d.sync_marks.is_empty());
    assert_eq!(d.bookmarks[0].updated_ms, 40);
    assert!(!d.settings.extensions_enabled, "extensions are opt-in");
    assert_eq!(d.settings_updated_ms, 1, "changed settings outrank factory ones");
    assert_eq!(d.theme_updated_ms, 0, "an untouched theme does not");
}

#[test]
fn a_1_0_vault_keeps_asking_about_the_last_session_and_shows_every_module() {
    let v6 = json!({ "schema_version": 6, "settings": { "vertical_tabs": true } });
    let m = migrate(v6).unwrap();
    assert!(m.changed, "so that a backup is taken before the first save");
    assert!(m.data.settings.vertical_tabs, "existing settings are preserved");
    assert!(!m.data.settings.restore_session && ["quick", "today", "note", "news", "vault", "actions"].iter().all(|id| !m.data.settings.home_hidden.iter().any(|h| h == id)));
    assert!(m.data.settings.download_limit_kbps == 0);
    assert!(!m.data.settings.clipboard_links && !m.data.settings.daily_rates, "the clipboard is not read and no rates are fetched unasked");
    assert!(!m.data.settings.recall && m.data.recall_key.is_empty() && m.data.local.ai_embed_model.is_empty(), "memory starts off");
    assert!(m.data.boards.is_empty() && m.data.workflows.is_empty() && m.data.topics.is_empty() && m.data.reports.is_empty());
    assert!(m.data.shred_sites.is_empty() && m.data.blocked_hosts.is_empty() && m.data.alias_address.is_empty() && m.data.passkeys.is_empty());
}

#[test]
fn v5_gains_the_new_switches_without_touching_the_rest() {
    let v5 = json!({
        "schema_version": 5,
        "settings": { "preconnect": false },
        "theme": { "accent": "#4CC9FF", "ghost_accent": "#E11D48", "glass_opacity": 0.5 }
    });
    let d = migrate(v5).unwrap().data;
    let s = d.settings;
    assert!(!s.preconnect, "existing settings are preserved");
    assert!(s.show_status_bar && s.strip_tracking && s.lookalike_warning && s.capture_guard);
    assert!(!s.vertical_tabs && !s.group_tabs && s.auto_duck);
    assert_eq!((d.theme.preset, d.theme.accent.as_str()), (ThemePreset::Onyx, "#4CC9FF"));
    assert!(d.snoozed.is_empty() && d.notes.is_empty() && d.cards.is_empty());
}

#[test]
fn the_public_view_has_no_notes_or_cards() {
    let mut d = VaultData::default();
    let (mut note, mut card) = (SecureNote::default(), Card::default());
    (note.body, card.number) = ("HUNTER-NOTE".into(), "HUNTER-CARD".into());
    d.notes.push(note);
    d.cards.push(card);
    assert!(!serde_json::to_string(&d.public_view()).unwrap().contains("HUNTER"));
}

#[test]
fn the_public_view_has_no_saved_logins() {
    let mut d = VaultData::default();
    let mut login = Credential::default();
    (login.password, login.username) = ("HUNTER-PASS".into(), "HUNTER-USER".into());
    d.passwords.push(login);
    d.sync_marks.push(SyncMark { kind: MarkKind::Password, key: "k".into(), at: 1, deleted: true });
    let view = d.public_view();
    assert!(view.passwords.is_empty() && view.sync_marks.is_empty());
    assert!(!serde_json::to_string(&view).unwrap().contains("HUNTER"));
}

#[test]
fn migration_table_covers_every_step() {
    assert_eq!(MIGRATIONS.len() as u32, CURRENT_SCHEMA - 1);
}

#[test]
fn a_2_0_0_vault_keeps_its_look_and_gains_the_2_0_1_choices() {
    let old = json!({
        "schema_version": 14,
        "settings": { "shield_enabled": false },
        "theme": { "preset": "frost", "accent": "#4CC9FF", "ghost_accent": "#E11D48", "glass_opacity": 0.5 }
    });
    let m = migrate(old).unwrap();
    assert_eq!(m.from_version, 14);
    let d = m.data;
    assert!(!d.settings.shield_enabled, "existing values are kept");
    assert_eq!(d.theme.preset, ThemePreset::Frost);
    assert_eq!(d.theme.mode, ThemeMode::Obsidian, "the dark look they had");
    assert_eq!((d.theme.glass_blur, d.theme.site_tint), (24, true));
    assert!(!d.settings.compact_bar && !d.settings.bookmarks_bar);
    assert_eq!(d.settings.auto_lock, AutoLock::OnClose, "the vault locked when the app closed");
    assert!(d.settings.workspaces.is_empty());
    assert_eq!(d.settings.clipboard_clear_secs, 30, "an existing vault keeps clearing copied secrets after 30 s");
}

#[test]
fn a_new_vault_does_not_clear_the_clipboard_unless_asked() {
    assert_eq!(Settings::default().clipboard_clear_secs, 0);
    assert_eq!(VaultData::default().schema_version, CURRENT_SCHEMA);
}

#[test]
fn auto_lock_says_how_long_idle_may_last() {
    assert_eq!(AutoLock::Session.idle_ms(), None);
    assert_eq!(AutoLock::OnClose.idle_ms(), None);
    assert_eq!(AutoLock::Minutes5.idle_ms(), Some(300_000));
    assert_eq!(AutoLock::Minutes15.idle_ms(), Some(900_000));
    assert_eq!(AutoLock::Minutes30.idle_ms(), Some(1_800_000));
    assert_eq!(AutoLock::Hour1.idle_ms(), Some(3_600_000));
    assert_eq!(serde_json::to_string(&AutoLock::Session).unwrap(), "\"session\"");
}

#[test]
fn a_2_0_1_vault_keeps_its_look_and_a_new_one_gets_lykia() {
    let d = migrate(json!({ "schema_version": 15, "theme": { "preset": "emerald", "mode": "system", "accent": "#38BDF8" } })).unwrap().data;
    assert_eq!((d.theme.preset, d.theme.light_preset, d.theme.mode), (ThemePreset::Emerald, ThemePreset::White, ThemeMode::System));
    assert_eq!((d.theme.accent.as_str(), d.theme.accent_auto), ("#38BDF8", false));
    assert_eq!(d.theme.wallpaper, Wallpaper::default(), "no picture appears by itself");
    // What 2.x never wrote because it was the default is still what 2.x showed.
    let bare = migrate(json!({ "schema_version": 15 })).unwrap().data.theme;
    assert_eq!((bare.preset, bare.mode, bare.accent.as_str()), (ThemePreset::Onyx, ThemeMode::Obsidian, "#10B981"));
    let home = migrate(json!({ "schema_version": 15, "settings": { "home_hidden": ["news"] } })).unwrap().data.settings.home_hidden;
    assert_eq!(home, ["news", "clock", "recent", "reading", "spaces"], "the page looks as it did");
    assert!(d.whats_new && !VaultData::default().whats_new, "only who knew the old one is told what changed");
    // The bars stay where they were too, written down or not; a new vault has the single row.
    let bars = migrate(json!({ "schema_version": 15, "settings": { "compact_bar": true } })).unwrap().data.settings;
    assert_eq!((bars.show_status_bar, bars.compact_bar, bars.toolbar), (true, true, bars_of_2_x()));
    let fresh = Settings::default();
    assert_eq!((fresh.show_status_bar, fresh.compact_bar, fresh.toolbar), (false, true, vec!["lock".to_string()]));
    assert_eq!(VaultData::default().theme.wallpaper.id, "lykia");
    assert_eq!(VaultData::default().theme.atmosphere.id, "", "nothing moves unless it is chosen");
    let new = VaultData::default().theme;
    assert_eq!((new.preset, new.light_preset, new.mode), (ThemePreset::Midnight, ThemePreset::Porcelain, ThemeMode::System));
    assert!(new.accent_auto);
    assert_eq!(new.page_accent(), "#394BA8");
    // A colour of the user's own goes to the pages as well; one left over from an older default does not.
    let kept = Theme { accent: "#345FE5".into(), ..new.clone() };
    assert_eq!((kept.page_accent(), Theme { accent_auto: false, ..kept.clone() }.page_accent()), ("#394BA8", "#345FE5"));
}
