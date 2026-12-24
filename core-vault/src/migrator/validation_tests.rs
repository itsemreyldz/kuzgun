use super::*;

fn theme(accent: &str, ghost: &str, glass: f32) -> Theme {
    Theme { accent: accent.into(), ghost_accent: ghost.into(), glass_opacity: glass, ..Theme::default() }
}

#[test]
fn theme_validation_rejects_bad_colors_and_clamps_opacity() {
    assert_eq!(theme("#00FFB4", "#ff2a5f", 2.0).validated().unwrap().glass_opacity, 0.95);
    for bad in ["00FFB4", "#00FFB", "#00FFB4F", "#GGGGGG", "red", "", "#00FFB4;}"] {
        assert!(theme(bad, "#FF2A5F", 0.7).validated().is_err(), "{bad:?}");
        assert!(theme("#00FFB4", bad, 0.7).validated().is_err(), "{bad:?}");
    }
    assert!(theme("#00FFB4", "#FF2A5F", f32::NAN).validated().is_err());
    assert!(theme("#00FFB4", "#FF2A5F", f32::INFINITY).validated().is_err());
    assert_eq!(theme("#00FFB4", "#FF2A5F", -5.0).validated().unwrap().glass_opacity, 0.3);
}

#[test]
fn bookmark_validation() {
    assert!(Bookmark::checked("T", "https://kuzgun.example/a?b=1", 1).is_ok());
    assert!(Bookmark::checked("T", "  http://localhost:3000  ", 1).is_ok());
    for bad in ["", "javascript:alert(1)", "file:///etc/passwd", "ftp://x.org/", "https://", "not a url",
                "https://a b.com/", "https://x.org/\nHost: evil", "data:text/html,hi"] {
        assert!(Bookmark::checked("T", bad, 1).is_err(), "{bad:?}");
    }
    assert!(Bookmark::checked("T", &format!("https://x.org/{}", "a".repeat(3000)), 1).is_err());
    let long = "ş".repeat(500);
    assert_eq!(Bookmark::checked(&long, "https://x.org/", 1).unwrap().title.chars().count(), 200);
    assert_eq!(Bookmark::checked("   ", "https://x.org/", 1).unwrap().title, "https://x.org/");
    let a = Bookmark::checked("T", "https://x.org/", 1).unwrap();
    let b = Bookmark::checked("T", "https://x.org/", 2).unwrap();
    assert_ne!(a.id, b.id);
    assert_eq!(a.id.len(), 16);
}

#[test]
fn glass_blur_stays_within_what_looks_like_glass() {
    let blur = |px| Theme { glass_blur: px, ..Theme::default() }.validated().unwrap().glass_blur;
    assert_eq!((blur(0), blur(24), blur(48), blur(200)), (0, 24, 48, 48));
}

#[test]
fn settings_validation_limits_the_clipboard_wait_and_the_workspace_list() {
    let with = |secs| Settings { clipboard_clear_secs: secs, ..Settings::default() }.validated();
    for ok in [0, 30, 300, 3600, 7200] {
        assert!(with(ok).is_ok(), "{ok}");
    }
    for bad in [1, 29, 60, 86_400] {
        assert!(with(bad).is_err(), "{bad}");
    }
    let one = |id: &str, accent: Option<&str>| {
        let mut s = Settings::default();
        s.workspaces.insert(id.into(), WorkspacePrefs { accent: accent.map(Into::into), ..Default::default() });
        s.validated()
    };
    assert!(one("work", Some("#38BDF8")).is_ok());
    assert!(one("work", None).is_ok());
    assert!(one("work", Some("red")).is_err());
    assert!(one("", None).is_err());
    assert!(one(&"x".repeat(65), None).is_err());
    let mut many = Settings::default();
    for i in 0..33 {
        many.workspaces.insert(format!("w{i}"), WorkspacePrefs::default());
    }
    assert!(many.validated().is_err());
}

#[test]
fn a_theme_from_outside_is_brought_into_range() {
    let odd = Theme {
        preset: ThemePreset::Porcelain,
        light_preset: ThemePreset::Ocean,
        text_size: 255,
        atmosphere: Atmosphere { id: "snow".into(), density: 255, speed: 255, wind: -128, ..Atmosphere::default() },
        wallpaper: Wallpaper { id: "lykia".into(), x: 200, scale: 9000, brightness: 0, dim: 255, blur: 255, ..Wallpaper::default() },
        ..Theme::default()
    }
    .validated()
    .unwrap();
    assert_eq!((odd.preset, odd.light_preset, odd.text_size), (ThemePreset::Graphite, ThemePreset::Porcelain, 130), "each side keeps a palette of its own kind");
    let a = &odd.atmosphere;
    assert_eq!((a.id.as_str(), a.density, a.speed, a.wind), ("snow", 100, 100, -100));
    assert!(Theme { atmosphere: Atmosphere { id: "lava".into(), ..Atmosphere::default() }, ..Theme::default() }.validated().is_err());
    let w = &odd.wallpaper;
    assert_eq!((w.x, w.scale, w.brightness, w.dim, w.blur), (100, 300, 50, 80, 40));
    for bad in ["../x", "https://a.example/p.png", "A", &"a".repeat(33)] {
        assert!(Theme { wallpaper: Wallpaper { id: bad.into(), ..Wallpaper::default() }, ..Theme::default() }.validated().is_err(), "{bad}");
    }
    assert!(ThemePreset::Adaptive.fits_light() && ThemePreset::Adaptive.fits_dark());
}

#[test]
fn the_layout_and_the_workspace_looks_are_brought_into_range() {
    let odd = |f: fn(&mut Settings)| {
        let mut s = Settings::default();
        f(&mut s);
        s.validated()
    };
    let s = odd(|s| (s.tab_width, s.rail_width, s.panel_width) = (5, 9000, 0)).unwrap();
    assert_eq!((s.tab_width, s.rail_width, s.panel_width), (120, 400, 320));
    assert_eq!(odd(|s| s.ring = ["xray", "xray", "ghost", "lock"].map(String::from).to_vec()).unwrap().ring, ["xray", "ghost", "lock"]);
    assert!(odd(|s| s.ring = vec!["xray".into()]).is_err(), "a ring of one is no ring");
    assert!(odd(|s| s.toolbar = Vec::new()).is_ok());
    assert!(odd(|s| s.toolbar = vec!["javascript:alert(1)".into()]).is_err());
    assert_eq!(odd(|s| s.never_sleep = vec!["WWW.Example.com".into(), "".into(), "a b".into()]).unwrap().never_sleep, ["example.com"]);
    let look = |dark, light, picture: &str| {
        let mut s = Settings::default();
        s.workspaces.insert("work".into(), WorkspacePrefs { preset: Some(dark), light_preset: Some(light), wallpaper: Some(picture.into()), ..Default::default() });
        s.validated().map(|s| s.workspaces["work"].clone())
    };
    let kept = look(ThemePreset::Ocean, ThemePreset::Glacier, "aurora").unwrap();
    assert_eq!((kept.preset, kept.light_preset), (Some(ThemePreset::Ocean), Some(ThemePreset::Glacier)));
    let wrong = look(ThemePreset::Glacier, ThemePreset::Ocean, "").unwrap();
    assert_eq!((wrong.preset, wrong.light_preset), (None, None), "a side takes a palette of its own kind only");
    assert!(look(ThemePreset::Ocean, ThemePreset::Glacier, "https://a.example/x.png").is_err());
}
