//! Account containers and temporary tabs: pages whose cookies and storage live in
//! their own profile folder, apart from the everyday one.

use std::path::{Path, PathBuf};
use std::time::Duration;

/// Containers whose sign-ins are kept between sessions.
pub const KEPT: [&str; 3] = ["work", "personal", "shopping"];
/// A throw-away profile of one tab.
pub const TEMPORARY: &str = "temp";
const ROOT: &str = "containers";
/// Present while folders still have to be deleted.
const WIPE_MARK: &str = "containers.wipe";

pub fn known(container: &str) -> bool {
    container.is_empty() || container == TEMPORARY || KEPT.contains(&container)
}

/// The profile folder of a page; `None` for the everyday profile. The second
/// (decoy) vault has containers of its own, so it never meets signed-in accounts.
pub fn folder(data_dir: &Path, container: &str, tab: &str, decoy: bool) -> Option<PathBuf> {
    let root = data_dir.join(ROOT);
    if container == TEMPORARY {
        Some(root.join("temp").join(tab))
    } else if KEPT.contains(&container) {
        Some(root.join(if decoy { "b" } else { "a" }).join(container))
    } else {
        None
    }
}

/// Delete a folder the engine may still be letting go of: a few tries, then stop.
pub fn remove_soon(path: PathBuf, mark: Option<PathBuf>) {
    std::thread::spawn(move || {
        for _ in 0..20 {
            std::thread::sleep(Duration::from_millis(500));
            if !path.exists() || std::fs::remove_dir_all(&path).is_ok() {
                if let Some(mark) = mark {
                    let _ = std::fs::remove_file(mark);
                }
                return;
            }
        }
    });
}

/// A temporary tab's page was closed: its cookies and cache go with it.
pub fn discard(data_dir: &Path, tab: &str) {
    let path = data_dir.join(ROOT).join("temp").join(tab);
    if path.exists() {
        remove_soon(path, None);
    }
}

/// Forget every container (part of clearing the session).
pub fn wipe(data_dir: &Path) {
    let root = data_dir.join(ROOT);
    if !root.exists() {
        return;
    }
    let mark = data_dir.join(WIPE_MARK);
    // Still there at the next start if the folders could not go now.
    let _ = std::fs::write(&mark, b"");
    remove_soon(root, Some(mark));
}

/// At start no page is open yet: finish a pending wipe and drop temporary profiles.
pub fn tidy_at_start(data_dir: &Path) {
    let mark = data_dir.join(WIPE_MARK);
    if mark.exists() {
        if std::fs::remove_dir_all(data_dir.join(ROOT)).is_ok() || !data_dir.join(ROOT).exists() {
            let _ = std::fs::remove_file(mark);
        }
    } else {
        let _ = std::fs::remove_dir_all(data_dir.join(ROOT).join("temp"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_containers_apart_and_only_accepts_known_ones() {
        let dir = Path::new("data");
        assert_eq!(folder(dir, "", "t1", false), None);
        assert_eq!(folder(dir, "../x", "t1", false), None);
        assert!(!known("../x") && known("") && known("work") && known("temp"));
        assert_ne!(folder(dir, "work", "t1", false), folder(dir, "personal", "t1", false));
        assert_eq!(folder(dir, "work", "t1", false), folder(dir, "work", "t2", false));
        assert_ne!(folder(dir, "work", "t1", false), folder(dir, "work", "t1", true));
        assert_ne!(folder(dir, "temp", "t1", false), folder(dir, "temp", "t2", false));
    }

    #[test]
    fn tidies_what_was_left_behind() {
        let dir = std::env::temp_dir().join(format!("kz-containers-{}", std::process::id()));
        let temp = folder(&dir, "temp", "t1", false).unwrap();
        let kept = folder(&dir, "work", "t1", false).unwrap();
        std::fs::create_dir_all(&temp).unwrap();
        std::fs::create_dir_all(&kept).unwrap();
        tidy_at_start(&dir);
        assert!(!temp.exists() && kept.exists());
        std::fs::write(dir.join(WIPE_MARK), b"").unwrap();
        tidy_at_start(&dir);
        assert!(!kept.exists() && !dir.join(WIPE_MARK).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
