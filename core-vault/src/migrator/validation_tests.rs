use super::*;

fn theme(accent: &str, ghost: &str, glass: f32) -> Theme {
    Theme { preset: ThemePreset::Onyx, accent: accent.into(), ghost_accent: ghost.into(), glass_opacity: glass }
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
