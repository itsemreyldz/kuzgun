//! How often KUZGUN comes back by itself after it lost its screen or its engine. Once or twice is a
//! mishap; a third time within two minutes is a computer on which the engine cannot run, and
//! starting again without end would only make a window blink. Then the user is asked.
//!
//! The file lies outside the vault, which is locked by then, and holds nothing but moments.

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

const FILE: &str = "comebacks.json";
/// Losses within this many seconds belong together.
const SPAN: u64 = 120;
/// This many of them are too many.
const LIMIT: usize = 3;

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// The losses that still count together with one at `now`. A moment in the future comes from a clock that was put back.
fn recent(kept: &[u64], now: u64) -> Vec<u64> {
    let mut all: Vec<u64> = kept.iter().copied().filter(|&t| t <= now && now - t < SPAN).collect();
    all.push(now);
    all
}

/// Another loss, at `now`: may KUZGUN come back without asking?
fn count(dir: &Path, now: u64) -> bool {
    let kept: Vec<u64> = std::fs::read(dir.join(FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let all = recent(&kept, now);
    if let Ok(bytes) = serde_json::to_vec(&all) {
        let _ = core_vault::filter_cache::write_atomic(&dir.join(FILE), &bytes);
    }
    all.len() < LIMIT
}

/// Whether KUZGUN should come back now. Waits for the user when it was lost too often: not for the main thread.
#[cfg(windows)]
pub(crate) fn wanted(dir: &Path) -> bool {
    if count(dir, now()) {
        return true;
    }
    crate::health::note("engine", "lost again and again; not started by itself");
    let again = ask();
    // Either way the count starts anew: the next start is the user's own.
    let _ = std::fs::remove_file(dir.join(FILE));
    again
}

/// Windows' own message: there is no engine to draw one of ours.
#[cfg(windows)]
fn ask() -> bool {
    use core_vault::lang::{tr, DISPLAY_NAME};
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDRETRY, MB_ICONWARNING, MB_RETRYCANCEL, MB_SETFOREGROUND};
    let text = windows_core::HSTRING::from(tr(
        "KUZGUN’un ekranını çizen motor kısa sürede üç kez durdu; bu yüzden kendiliğinden yeniden başlatılmıyor.\n\nKasanız kilitlendi, verileriniz yerinde. Bilgisayarı yeniden başlatmak veya ekran kartı sürücüsünü güncellemek yardımcı olabilir.",
    ));
    let title = windows_core::HSTRING::from(DISPLAY_NAME);
    // SAFETY: both strings outlive the call, which returns when the user has answered.
    unsafe { MessageBoxW(None, &text, &title, MB_RETRYCANCEL | MB_ICONWARNING | MB_SETFOREGROUND) == IDRETRY }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comes_back_twice_and_then_asks() {
        let dir = std::env::temp_dir().join(format!("kuzgun-comeback-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(count(&dir, 1_000));
        assert!(count(&dir, 1_030));
        assert!(!count(&dir, 1_060), "the third within two minutes");
        // Long afterwards it is a mishap again.
        assert!(count(&dir, 9_000));
        std::fs::write(dir.join(FILE), "{").unwrap();
        assert!(count(&dir, 9_001), "a damaged file is no reason to stay away");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_clock_that_was_put_back_does_not_count() {
        assert_eq!(recent(&[5_000, 5_010], 100), vec![100]);
        assert_eq!(recent(&[10, 90], 130), vec![90, 130]);
    }
}
