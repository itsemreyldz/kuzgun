use super::*;

#[test]
fn hex_and_rgb_notations_become_one_hex() {
    for (css, hex) in [
        ("#1da1f2", "#1DA1F2"),
        ("#FFF", "#FFFFFF"),
        ("#abc", "#AABBCC"),
        ("#11223344", "#112233"),
        ("  #FF4500 ", "#FF4500"),
        ("rgb(29, 161, 242)", "#1DA1F2"),
        ("rgb(29 161 242)", "#1DA1F2"),
        ("rgba(255, 69, 0, 0.5)", "#FF4500"),
        ("RGB(0,0,0)", "#000000"),
    ] {
        assert_eq!(parse(css).as_deref(), Some(hex), "{css}");
    }
}

#[test]
fn anything_else_is_no_colour_at_all() {
    for bad in [
        "", "red", "#12", "#12345", "#gggggg", "rgb(1,2)", "rgb(256,0,0)", "rgb(-1,0,0)", "rgb(a,b,c)", "url(x)",
        "javascript:alert(1)", "#fff; background: url(//evil)", "var(--x)", &"#".repeat(200),
    ] {
        assert_eq!(parse(bad), None, "{bad}");
    }
}

#[test]
fn the_page_script_only_returns_the_theme_color_text() {
    // It reads one attribute and returns a short string: no DOM is added to the page.
    assert!(SCRIPT.contains("theme-color"));
    assert!(!SCRIPT.contains("createElement"));
    assert!(!SCRIPT.contains("appendChild"));
}
