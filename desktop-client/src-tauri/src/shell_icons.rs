//! Windows keeps its own copy of a program's picture, and an update leaves the old one on the desktop.
//!
//! The setup does tell Windows, but with an administrator's rights, and then only the small sizes are drawn anew: the
//! desktop's stays as it was. The same word from the user's own account renews all of them. So the setups start the new
//! program once for just that, as the user, and the first start of another version says it again, for the accounts
//! that were not there during the update. No shortcut is read or written: what the user changed stays the user's.

use std::path::Path;

/// What the setups start the program with.
const ARGUMENT: &str = "--renew-icons";
/// The version whose picture this account has been told about.
const TOLD: &str = "shell-icons";

/// True when this start was only for the pictures: the program leaves at once.
pub fn asked() -> bool {
    let asked = only_this(std::env::args().skip(1));
    if asked {
        renew();
    }
    asked
}

fn only_this(mut arguments: impl Iterator<Item = String>) -> bool {
    arguments.next().as_deref() == Some(ARGUMENT) && arguments.next().is_none()
}

/// Once for every version and account. A copy that was never installed has no shortcut of its own.
pub fn after_update(data_dir: &Path, not_installed: bool) {
    if !not_installed && is_news(data_dir, env!("CARGO_PKG_VERSION")) {
        std::thread::spawn(renew);
    }
}

fn is_news(data_dir: &Path, version: &str) -> bool {
    let file = data_dir.join(TOLD);
    if std::fs::read_to_string(&file).is_ok_and(|told| told == version) {
        return false;
    }
    // A folder that cannot be written would ask Windows at every start.
    std::fs::write(&file, version).is_ok()
}

#[cfg(windows)]
fn renew() {
    use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_FLUSH};
    // SAFETY: this event takes no item, and Windows is told so with two empty pointers.
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, None, None) };
}

#[cfg(not(windows))]
fn renew() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_bare_word_of_the_setup_ends_the_start() {
        let asked = |list: &[&str]| only_this(list.iter().map(|a| a.to_string()));
        assert!(asked(&["--renew-icons"]));
        assert!(!asked(&[]));
        assert!(!asked(&["https://example.org"]));
        assert!(!asked(&["--renew-icons", "https://example.org"]), "a page that was handed over is still opened");
    }

    #[test]
    fn an_account_is_told_once_for_every_version() {
        let dir = tempfile::tempdir().unwrap();
        assert!(is_news(dir.path(), "3.2.0"));
        assert!(!is_news(dir.path(), "3.2.0"));
        assert!(is_news(dir.path(), "3.2.1"));
        assert!(!is_news(&dir.path().join("missing"), "3.2.1"), "a folder that is not there is not asked about at every start");
    }
}
