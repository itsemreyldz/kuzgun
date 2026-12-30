//! The small player let go of while the hand still moves goes on a little in that direction and lies against an edge
//! that is close. While it is held Windows itself moves it, exactly with the pointer. Speeds above 1800 px a
//! second count as that, and the way is what 85 ms of that speed make.

use super::Rect;

const FASTEST: f32 = 1800.0;
const GLIDE_S: f32 = 0.085;
/// Slower than this it is being put somewhere, to the pixel.
const PUT: f32 = 250.0;
/// How close an edge pulls, and how far from an edge it lay against it must be left to come off, in logical pixels.
const PULL: i32 = 16;
const HOLD: i32 = 28;
/// Only the last movement counts, and a hand that has stopped throws nothing.
const RECENT_MS: u64 = 100;
const STOPPED_MS: u64 = 60;
/// How long the way to its place takes.
pub(super) const WAY_MS: f32 = 180.0;

/// Pixels a second across and down. `samples`: when, left and top, oldest first; `end`: when it was let go.
pub(super) fn speed(samples: &[(u64, i32, i32)], end: u64) -> (f32, f32) {
    let Some(&(last, x, y)) = samples.last().filter(|s| end.saturating_sub(s.0) <= STOPPED_MS) else { return (0.0, 0.0) };
    let Some(&(first, from_x, from_y)) = samples.iter().find(|s| last.saturating_sub(s.0) <= RECENT_MS) else { return (0.0, 0.0) };
    // Two news of one moment say nothing about a speed.
    if last - first < 8 {
        return (0.0, 0.0);
    }
    let seconds = (last - first) as f32 / 1000.0;
    let speed = ((x - from_x) as f32 / seconds, (y - from_y) as f32 / seconds);
    if speed.0.hypot(speed.1) < PUT { (0.0, 0.0) } else { speed }
}

/// One direction: where a box from `at`, `size` long, comes to lie between `lo` and `hi`. `began`: where it was taken.
fn along(began: i32, at: i32, size: i32, (lo, hi): (i32, i32), speed: f32, scale: f32) -> i32 {
    let far = hi - size;
    let way = (speed.clamp(-FASTEST * scale, FASTEST * scale) * GLIDE_S).round() as i32;
    // Thrown, it stays whole on the screen; put down half outside on purpose, it stays there.
    let end = if way == 0 { at } else { (at + way).clamp(lo.min(at), far.max(at)) };
    let reach = |edge: i32| ((if (began - edge).abs() <= 1 { HOLD } else { PULL }) as f32 * scale) as i32;
    if (end - lo).abs() <= reach(lo) {
        lo
    } else if (end - far).abs() <= reach(far) {
        far
    } else {
        end
    }
}

/// Where the player let go of at `at` comes to lie on `work`, the free part of its screen.
pub(super) fn landing(began: Rect, at: Rect, work: Rect, speed: (f32, f32), scale: f32) -> Rect {
    let left = along(began.left, at.left, at.width(), (work.left, work.right), speed.0, scale);
    let top = along(began.top, at.top, at.height(), (work.top, work.bottom), speed.1, scale);
    Rect { left, top, right: left + at.width(), bottom: top + at.height() }
}

/// How much of the way is behind it: quick at first, no swing past the place.
pub(super) fn gone(ms: f32) -> f32 {
    1.0 - (1.0 - (ms / WAY_MS).clamp(0.0, 1.0)).powi(3)
}
