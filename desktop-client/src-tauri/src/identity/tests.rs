use super::*;

const SCREEN: Rect = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };

fn rect(left: i32, top: i32, width: i32, height: i32) -> Rect {
    Rect { left, top, right: left + width, bottom: top + height }
}

#[test]
fn the_player_comes_back_where_it_was_left() {
    let left = rect(1500, 780, 400, 225);
    assert_eq!(placed(left, rect(1531, 803, 368, 207), SCREEN), left);
}

#[test]
fn another_shape_keeps_the_width_and_the_corner() {
    // An upright video after a wide one, held by the lower right corner.
    assert_eq!(placed(rect(1500, 780, 400, 225), rect(0, 0, 225, 400), SCREEN), rect(1500, 294, 400, 711));
    // The upper left corner stays when that was the near one.
    assert_eq!(placed(rect(20, 20, 400, 225), rect(0, 0, 400, 300), SCREEN), rect(20, 20, 400, 300));
}

#[test]
fn it_is_whole_on_the_screen_that_is_there() {
    // The second screen was taken away: Windows names the nearest one.
    assert_eq!(placed(rect(2500, 900, 400, 225), rect(0, 0, 400, 225), SCREEN), rect(1520, 815, 400, 225));
    // A tall video on a low screen shrinks with its shape.
    let low = Rect { left: 0, top: 0, right: 1280, bottom: 680 };
    let tall = placed(rect(0, 0, 600, 1066), rect(0, 0, 90, 160), low);
    assert_eq!((tall.height(), tall.width()), (680, 382));
    // Screens left of the main one have negative places.
    let second = Rect { left: -1920, top: 0, right: 0, bottom: 1040 };
    assert_eq!(placed(rect(-1900, 10, 400, 225), rect(0, 0, 400, 225), second), rect(-1900, 10, 400, 225));
}

/// Taken in the middle of the screen, unless it says where.
fn left(at: Rect, speed: (f32, f32)) -> Rect {
    throw::landing(rect(700, 400, 400, 225), at, SCREEN, speed, 1.0)
}

#[test]
fn it_lies_against_an_edge_it_was_left_close_to() {
    let still = (0.0, 0.0);
    assert_eq!(left(rect(1510, 805, 400, 225), still), rect(1520, 815, 400, 225));
    assert_eq!(left(rect(-9, 300, 400, 225), still), rect(0, 300, 400, 225));
    // Further away, or already there, nothing moves it. Half outside on purpose is a place too.
    assert_eq!(left(rect(1400, 300, 400, 225), still), rect(1400, 300, 400, 225));
    assert_eq!(left(rect(0, 815, 400, 225), still), rect(0, 815, 400, 225));
    assert_eq!(left(rect(-150, 300, 400, 225), still), rect(-150, 300, 400, 225));
}

#[test]
fn an_edge_lets_go_later_than_it_pulls() {
    let (docked, free, at) = (rect(0, 300, 400, 225), rect(700, 300, 400, 225), rect(22, 300, 400, 225));
    assert_eq!(throw::landing(docked, at, SCREEN, (0.0, 0.0), 1.0), docked);
    assert_eq!(throw::landing(free, at, SCREEN, (0.0, 0.0), 1.0), at);
    assert_eq!(throw::landing(docked, rect(30, 300, 400, 225), SCREEN, (0.0, 0.0), 1.0).left, 30);
    // The same hand movement on a screen drawn twice as large.
    assert_eq!(throw::landing(free, rect(30, 300, 400, 225), SCREEN, (0.0, 0.0), 2.0).left, 0);
}

#[test]
fn thrown_it_goes_on_a_little_and_never_leaves_the_screen() {
    assert_eq!(left(rect(700, 400, 400, 225), (1000.0, 0.0)), rect(785, 400, 400, 225));
    // However fast the hand was, the way has an end.
    assert_eq!(left(rect(700, 400, 400, 225), (90_000.0, 0.0)), rect(853, 400, 400, 225));
    assert_eq!(left(rect(1450, 700, 400, 225), (1800.0, 1800.0)), rect(1520, 815, 400, 225));
    assert_eq!(left(rect(60, 40, 400, 225), (-1800.0, -1800.0)), rect(0, 0, 400, 225));
}

#[test]
fn only_a_hand_that_still_moves_throws() {
    let moving = [(0, 0, 0), (40, 20, 0), (80, 60, 0), (120, 100, 0)];
    assert_eq!(throw::speed(&moving, 125), (1000.0, 0.0));
    // It stopped first; it was put down slowly; there is one piece of news only.
    assert_eq!(throw::speed(&moving, 190), (0.0, 0.0));
    assert_eq!(throw::speed(&[(0, 0, 0), (90, 9, 0)], 92), (0.0, 0.0));
    assert_eq!(throw::speed(&moving[..1], 1), (0.0, 0.0));
    assert_eq!(throw::speed(&[], 0), (0.0, 0.0));
}

#[test]
fn the_way_ends_at_the_place_and_never_turns_back() {
    let steps: Vec<f32> = (0..=20).map(|i| throw::gone(i as f32 * throw::WAY_MS / 20.0)).collect();
    assert!(steps.windows(2).all(|w| w[0] <= w[1]) && steps[0] == 0.0 && steps[20] == 1.0);
    assert_eq!(throw::gone(9999.0), 1.0);
}

#[test]
fn what_is_kept_says_nothing_about_the_video() {
    let place = Place { at: Some([1, 2, 3, 4]), on_top: false };
    assert_eq!(serde_json::to_string(&place).unwrap(), r#"{"at":[1,2,3,4],"on_top":false}"#);
    // A file somebody edited, or an older one, is no reason to lose the player.
    assert_eq!(serde_json::from_str::<Place>("{}").unwrap(), Place::default());
    assert!(serde_json::from_str::<Place>("[").is_err());
}
