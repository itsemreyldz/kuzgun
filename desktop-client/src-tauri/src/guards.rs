//! What happens to a page address before it loads: tracking identifiers are
//! removed and imitation addresses are held back. Runs inside navigation
//! callbacks, so it keeps its own switches instead of reading the vault.

use core_vault::protect::{self, Lookalike};
use parking_lot::Mutex;
use std::{
    collections::{HashMap, HashSet},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

/// A site that adds the identifiers back by redirecting is let through for this long.
const LOOP_WINDOW: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq)]
pub enum Verdict {
    Pass,
    /// Load this address instead.
    Clean(String),
    /// Ask the user first.
    Warn(Lookalike),
}

pub struct Guards {
    strip_tracking: AtomicBool,
    lookalike: AtomicBool,
    /// Hosts the user chose to visit despite the warning (this run only).
    allowed: Mutex<HashSet<String>>,
    /// Pane id → the address it was last cleaned to, and when.
    cleaned: Mutex<HashMap<String, (String, Instant)>>,
}

impl Default for Guards {
    fn default() -> Self {
        Self {
            // Safe defaults while the vault is still locked.
            strip_tracking: AtomicBool::new(true),
            lookalike: AtomicBool::new(true),
            allowed: Mutex::default(),
            cleaned: Mutex::default(),
        }
    }
}

fn host_of(url: &str) -> Option<String> {
    tauri::Url::parse(url).ok()?.host_str().map(str::to_ascii_lowercase)
}

impl Guards {
    pub fn set(&self, strip_tracking: bool, lookalike: bool) {
        self.strip_tracking.store(strip_tracking, Ordering::Relaxed);
        self.lookalike.store(lookalike, Ordering::Relaxed);
    }

    /// The user read the warning and wants to go on.
    pub fn allow(&self, url: &str) {
        if let Some(host) = host_of(url) {
            self.allowed.lock().insert(host);
        }
    }

    pub fn forget(&self) {
        self.allowed.lock().clear();
        self.cleaned.lock().clear();
    }

    pub fn judge(&self, pane: &str, url: &str, now: Instant) -> Verdict {
        if self.lookalike.load(Ordering::Relaxed) {
            if let Some(found) = protect::lookalike(url) {
                if !host_of(url).is_some_and(|h| self.allowed.lock().contains(&h)) {
                    return Verdict::Warn(found);
                }
            }
        }
        if !self.strip_tracking.load(Ordering::Relaxed) {
            return Verdict::Pass;
        }
        let Some(clean) = protect::clean_url(url) else { return Verdict::Pass };
        let mut cleaned = self.cleaned.lock();
        if let Some((last, at)) = cleaned.get(pane) {
            if *last == clean && now.duration_since(*at) < LOOP_WINDOW {
                return Verdict::Pass;
            }
        }
        cleaned.insert(pane.to_string(), (clean.clone(), now));
        Verdict::Clean(clean)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_are_cleaned_once_so_a_redirecting_site_cannot_loop() {
        let g = Guards::default();
        let now = Instant::now();
        let dirty = "https://a.example/p?utm_source=x";
        assert_eq!(g.judge("t1", dirty, now), Verdict::Clean("https://a.example/p".into()));
        assert_eq!(g.judge("t1", dirty, now + Duration::from_secs(1)), Verdict::Pass, "redirected back: let it be");
        assert_eq!(g.judge("t2", dirty, now), Verdict::Clean("https://a.example/p".into()), "per tab");
        assert!(matches!(g.judge("t1", dirty, now + LOOP_WINDOW), Verdict::Clean(_)), "a later click is cleaned again");
        assert_eq!(g.judge("t1", "https://a.example/p?id=1", now), Verdict::Pass);
    }

    #[test]
    fn imitations_wait_for_the_user_and_the_switches_turn_both_off() {
        let g = Guards::default();
        let now = Instant::now();
        assert!(matches!(g.judge("t", "https://paypa1.com/", now), Verdict::Warn(_)));
        g.allow("https://paypa1.com/anything");
        assert_eq!(g.judge("t", "https://paypa1.com/", now), Verdict::Pass);
        g.forget();
        assert!(matches!(g.judge("t", "https://paypa1.com/", now), Verdict::Warn(_)));
        g.set(false, false);
        assert_eq!(g.judge("t", "https://paypa1.com/?gclid=1", now), Verdict::Pass);
    }
}
