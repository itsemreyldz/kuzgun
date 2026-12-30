//! A window whose screen is gone, or whose place makes no sense, comes back into sight.

use tauri::{AppHandle, Manager, PhysicalPosition};

/// A window that shows this much of its top edge can be reached with the mouse.
const HANDLE: (i32, i32) = (120, 24);

/// Left, top, width and height, in the pixels of the whole desktop: left of the main screen they are negative.
pub(crate) type Area = (i32, i32, i32, i32);

/// Where the window has to go, or `None` while its top edge can be seen on one of the screens.
fn back_in_sight(at: Area, screens: &[Area]) -> Option<(i32, i32)> {
    let (x, y, w, h) = at;
    let shown = |s: &Area| {
        let wide = x.saturating_add(w).min(s.0 + s.2) - x.max(s.0);
        let high = y.saturating_add(HANDLE.1).min(s.1 + s.3) - y.max(s.1);
        wide >= HANDLE.0.min(w) && high >= HANDLE.1
    };
    if screens.iter().any(shown) {
        return None;
    }
    // The screen nearest to where it was; whole on it if it fits, by its top left corner if it does not.
    let (mid_x, mid_y) = (i64::from(x) + i64::from(w / 2), i64::from(y) + i64::from(h / 2));
    let far = |s: &&Area| {
        let dx = mid_x - i64::from(s.0) - i64::from(s.2 / 2);
        let dy = mid_y - i64::from(s.1) - i64::from(s.3 / 2);
        dx.saturating_mul(dx).saturating_add(dy.saturating_mul(dy))
    };
    let s = screens.iter().min_by_key(far)?;
    Some((x.clamp(s.0, (s.0 + s.2 - w).max(s.0)), y.clamp(s.1, (s.1 + s.3 - h).max(s.1))))
}

/// Bring the main window back if it lies where no screen is. Nothing happens to one that can be seen.
pub(crate) fn main_window(app: &AppHandle) {
    let Some(window) = app.get_window(crate::panes::MAIN_LABEL) else { return };
    // A window that is put away or fills its screen is placed by the system.
    if window.is_minimized().unwrap_or(true) || window.is_maximized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) {
        return;
    }
    let (Ok(at), Ok(size), Ok(screens)) = (window.outer_position(), window.outer_size(), window.available_monitors()) else { return };
    let areas: Vec<Area> = screens
        .iter()
        .map(|m| {
            let a = m.work_area();
            (a.position.x, a.position.y, a.size.width as i32, a.size.height as i32)
        })
        .collect();
    if let Some((x, y)) = back_in_sight((at.x, at.y, size.width as i32, size.height as i32), &areas) {
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

#[cfg(test)]
mod tests {
    use super::back_in_sight;

    const MAIN: (i32, i32, i32, i32) = (0, 0, 1920, 1040);
    /// To the left of the main one, larger and set higher.
    const LEFT: (i32, i32, i32, i32) = (-2560, -200, 2560, 1400);

    #[test]
    fn a_window_that_can_be_reached_is_left_alone() {
        for at in [(300, 200, 1280, 800), (-2000, -100, 1280, 800), (-700, 100, 1280, 800), (1800, 900, 1280, 800)] {
            assert_eq!(back_in_sight(at, &[MAIN, LEFT]), None, "{at:?}");
        }
        assert_eq!(back_in_sight((5000, 5000, 100, 100), &[]), None, "no screen at all: nowhere to go");
    }

    #[test]
    fn a_window_of_a_screen_that_was_unplugged_comes_back_whole() {
        assert_eq!(back_in_sight((-2000, -100, 1280, 800), &[MAIN]), Some((0, 0)));
        assert_eq!(back_in_sight((2500, 300, 1280, 800), &[MAIN]), Some((640, 240)));
        // Its lower part is in sight, but there is nothing to take hold of.
        assert_eq!(back_in_sight((300, -400, 1280, 800), &[MAIN]), Some((300, 0)));
        // Larger than the screen that is left: its top left corner counts.
        assert_eq!(back_in_sight((-2500, -150, 2400, 1300), &[MAIN]), Some((0, 0)));
    }

    #[test]
    fn a_place_that_makes_no_sense_is_no_trouble() {
        assert_eq!(back_in_sight((i32::MAX, i32::MIN, 1280, 800), &[MAIN]), Some((640, 0)));
        // Windows puts away minimised windows at -32000.
        assert_eq!(back_in_sight((-32000, -32000, 1280, 800), &[MAIN]), Some((0, 0)));
    }
}
