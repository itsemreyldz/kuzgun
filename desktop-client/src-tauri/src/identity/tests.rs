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

#[test]
fn what_is_kept_says_nothing_about_the_video() {
    let place = Place { at: Some([1, 2, 3, 4]), on_top: false };
    assert_eq!(serde_json::to_string(&place).unwrap(), r#"{"at":[1,2,3,4],"on_top":false}"#);
    // A file somebody edited, or an older one, is no reason to lose the player.
    assert_eq!(serde_json::from_str::<Place>("{}").unwrap(), Place::default());
    assert!(serde_json::from_str::<Place>("[").is_err());
}
