use super::*;
use std::time::{Duration, Instant};

const WORK: ScreenRect = ScreenRect { x: 0.0, y: 0.0, w: 1920.0, h: 1040.0 };

fn rect(x: f64, y: f64, w: f64, h: f64) -> ScreenRect {
    ScreenRect { x, y, w, h }
}

#[test]
fn anchored_rect_opens_below_the_button_by_default() {
    let at = anchored_rect(rect(100.0, 40.0, 30.0, 30.0), (280.0, 400.0), WORK);
    assert_eq!((at.x, at.y), (100.0, 70.0));
    assert_eq!((at.w, at.h), (280.0, 400.0));
}

#[test]
fn anchored_rect_flips_above_when_below_overflows() {
    let at = anchored_rect(rect(100.0, 900.0, 30.0, 30.0), (280.0, 400.0), WORK);
    assert_eq!(at.y, 500.0, "bottom edge sits on the button's top edge");
}

#[test]
fn anchored_rect_clamps_to_work_area_right_edge() {
    let at = anchored_rect(rect(1900.0, 40.0, 20.0, 30.0), (280.0, 400.0), WORK);
    assert_eq!(at.x, 1640.0);
}

#[test]
fn anchored_rect_never_larger_than_work_area() {
    let at = anchored_rect(rect(10.0, 10.0, 10.0, 10.0), (5000.0, 5000.0), WORK);
    assert_eq!((at.w, at.h), (1920.0, 1040.0));
    assert_eq!((at.x, at.y), (0.0, 0.0));
}

#[test]
fn client_box_becomes_screen_box_with_scale() {
    // 1.5 scale: a 100×20 CSS box at (10, 8) in a window whose content starts at (200, 100).
    let at = to_screen(rect(10.0, 8.0, 100.0, 20.0), (200, 100), 1.5);
    assert_eq!(at, rect(215.0, 112.0, 150.0, 30.0));
}

#[test]
fn the_click_that_closed_a_popup_does_not_reopen_it() {
    let t0 = Instant::now();
    let last = Some((PopupKind::Menu, t0));
    assert!(!should_open(last, PopupKind::Menu, t0 + Duration::from_millis(100)));
    assert!(should_open(last, PopupKind::Menu, t0 + Duration::from_millis(600)));
    assert!(should_open(last, PopupKind::Workspaces, t0 + Duration::from_millis(100)));
    assert!(should_open(None, PopupKind::Menu, t0));
}

#[test]
fn every_kind_has_a_size_that_fits_a_small_screen() {
    for kind in PopupKind::ALL {
        let (w, h) = default_size(kind);
        assert!((200.0..=700.0).contains(&w) && (150.0..=640.0).contains(&h), "{kind:?} {w}x{h}");
    }
}

#[test]
fn fitting_keeps_the_window_next_to_its_button() {
    let below = fit_rect(rect(100.0, 40.0, 30.0, 30.0), WORK, 1.0, 280.0, 120.0);
    assert_eq!((below.y, below.h), (70.0, 120.0));
    // Near the bottom edge it stays above the button, its bottom on the button's top.
    let above = fit_rect(rect(100.0, 900.0, 30.0, 30.0), WORK, 1.0, 280.0, 120.0);
    assert_eq!((above.y, above.h), (780.0, 120.0));
}

#[test]
fn fitting_scales_logical_size_to_physical_pixels() {
    let at = fit_rect(rect(150.0, 60.0, 45.0, 45.0), WORK, 1.5, 280.0, 100.0);
    assert_eq!((at.w, at.h), (420.0, 150.0));
}
