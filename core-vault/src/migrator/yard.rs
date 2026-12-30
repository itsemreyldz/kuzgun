//! What was built in the snow of a new tab, for a user who asked to keep it.

use crate::{Error, Result};
use serde::{Deserialize, Serialize};

const VERSION: u8 = 1;
const EXTRAS: [&str; 9] = ["nose", "eyes", "buttons", "arms", "hat", "scarf", "glasses", "feather", "raven"];
const SCARVES: [&str; 5] = ["porcelain", "iris", "lilac", "dawn", "shore"];

/// The snowmen the user asked to keep. Shapes and places only: no movement, no picture, no text of theirs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnowYard {
    pub v: u8,
    pub statues: Vec<Statue>,
}

/// Places and sizes in thousandths of the page, so that they fit every window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Statue {
    pub x: u16,
    pub y: u16,
    /// From the lowest ball up.
    pub balls: Vec<u16>,
    pub extras: Vec<String>,
    pub scarf: String,
}

impl SnowYard {
    pub(super) fn validated(self) -> Result<SnowYard> {
        let good = |s: &Statue| {
            s.x <= 1000
                && s.y <= 1000
                && (2..=3).contains(&s.balls.len())
                && s.balls.iter().all(|r| (10..=130).contains(r))
                && s.extras.len() <= EXTRAS.len()
                && s.extras.iter().all(|e| EXTRAS.contains(&e.as_str()))
                && SCARVES.contains(&s.scarf.as_str())
        };
        if self.v != VERSION || self.statues.len() > 3 || !self.statues.iter().all(good) {
            return Err(Error::InvalidInput("not a snow yard this version can have made"));
        }
        Ok(self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn man() -> Statue {
        Statue { x: 500, y: 620, balls: vec![90, 66, 48], extras: vec!["nose".into(), "raven".into()], scarf: "iris".into() }
    }

    #[test]
    fn only_what_the_workshop_can_build_is_kept() {
        let yard = |statues| SnowYard { v: VERSION, statues };
        assert!(yard(vec![man(), man(), man()]).validated().is_ok());
        assert!(yard(vec![man(); 4]).validated().is_err());
        for odd in [
            Statue { x: 1001, ..man() },
            Statue { balls: vec![90], ..man() },
            Statue { balls: vec![90, 900], ..man() },
            Statue { extras: vec!["<b>".into()], ..man() },
            Statue { scarf: "url(x)".into(), ..man() },
        ] {
            assert!(yard(vec![odd]).validated().is_err());
        }
        assert!(SnowYard { v: 2, statues: vec![] }.validated().is_err());
    }
}
