//! Account containers and temporary tabs: pages whose cookies and storage live in
//! their own profile folder, apart from the everyday one.

use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Containers whose sign-ins are kept between sessions.
pub const KEPT: [&str; 3] = ["work", "personal", "shopping"];
/// The work spaces; one that keeps its sign-ins apart has a container named `ws-<space>`.
const SPACES: [&str; 7] = ["daily", "work", "school", "research", "dev", "finance", "game"];
/// A throw-away profile of one tab.
pub const TEMPORARY: &str = "temp";
const ROOT: &str = "containers";
/// Present while folders still have to be deleted.
const WIPE_MARK: &str = "containers.wipe";

/// A container whose sign-ins are kept between sessions: an account one or a work space's own.
pub fn is_kept(container: &str) -> bool {
    KEPT.contains(&container) || container.strip_prefix("ws-").is_some_and(|space| SPACES.contains(&space))
}

/// Every kept container there can be.
pub fn kept_all() -> Vec<String> {
    KEPT.iter().map(|c| c.to_string()).chain(SPACES.iter().map(|s| format!("ws-{s}"))).collect()
}

pub fn known(container: &str) -> bool {
    container.is_empty() || container == TEMPORARY || is_kept(container)
}

/// The profile folder of a page; `None` for the everyday profile. The second
/// (decoy) vault has containers of its own, so it never meets signed-in accounts.
pub fn folder(data_dir: &Path, container: &str, tab: &str, decoy: bool) -> Option<PathBuf> {
    let root = data_dir.join(ROOT);
    if container == TEMPORARY {
        Some(root.join("temp").join(if decoy { format!("b.{tab}") } else { tab.to_owned() }))
    } else if decoy && container.is_empty() {
        Some(root.join("b").join("day"))
    } else if is_kept(container) {
        Some(root.join(if decoy { "b" } else { "a" }).join(container))
    } else {
        None
    }
}

/// The profile folder of a tunnelled page. Pages that share an engine must share
/// its switches, so every proxy address has its own. All of it lies under the
/// throw-away folder: nothing of a tunnel survives the next start.
pub fn tunnel_folder(data_dir: &Path, container: &str, tab: &str, address: &str, decoy: bool) -> PathBuf {
    let digest: String = Sha256::digest(address.as_bytes()).iter().take(8).map(|b| format!("{b:02x}")).collect();
    let who = match container {
        // A temporary tab shares with no other.
        TEMPORARY => tab,
        "" => "day",
        kept => kept,
    };
    let side = if decoy { "b" } else { "a" };
    data_dir.join(ROOT).join(TEMPORARY).join("tunnel").join(format!("{side}-{who}-{digest}"))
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
    for name in [tab.to_owned(), format!("b.{tab}")] {
        let path = data_dir.join(ROOT).join("temp").join(name);
        if path.exists() {
            remove_soon(path, None);
        }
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
        assert_eq!(folder(dir, "", "t1", true), Some(dir.join(ROOT).join("b/day")));
        assert_eq!(folder(dir, "../x", "t1", false), None);
        assert!(!known("../x") && known("") && known("work") && known("temp"));
        assert_ne!(folder(dir, "work", "t1", false), folder(dir, "personal", "t1", false));
        assert_eq!(folder(dir, "work", "t1", false), folder(dir, "work", "t2", false));
        assert_ne!(folder(dir, "work", "t1", false), folder(dir, "work", "t1", true));
        assert_ne!(folder(dir, "temp", "t1", false), folder(dir, "temp", "t2", false));
        assert_ne!(folder(dir, "temp", "t1", false), folder(dir, "temp", "t1", true));
    }

    #[test]
    fn a_work_space_can_keep_its_sign_ins_apart_and_nothing_else_passes_for_one() {
        let dir = Path::new("data");
        for space in SPACES {
            let name = format!("ws-{space}");
            assert!(known(&name) && is_kept(&name), "{name}");
            assert!(folder(dir, &name, "t1", false).is_some());
            assert_eq!(folder(dir, &name, "t1", false), folder(dir, &name, "t2", false));
            assert_ne!(folder(dir, &name, "t1", false), folder(dir, &name, "t1", true));
        }
        assert_ne!(folder(dir, "ws-work", "t", false), folder(dir, "work", "t", false), "not the account container of the same name");
        assert_ne!(folder(dir, "ws-work", "t", false), folder(dir, "ws-school", "t", false));
        for bad in ["ws-ghost", "ws-", "ws-..", "ws-work/..", "ws-Work", "WS-work", "ws-work "] {
            assert!(!known(bad) && folder(dir, bad, "t", false).is_none(), "{bad:?}");
        }
        assert_eq!(kept_all().len(), 10);
        assert!(kept_all().iter().all(|c| is_kept(c)));
    }

    #[test]
    fn every_proxy_and_kind_of_tab_has_its_own_throw_away_folder() {
        let dir = Path::new("data");
        let tor = |c: &str, t: &str, address: &str, decoy| tunnel_folder(dir, c, t, address, decoy);
        let one = tor("", "t1", "socks5://127.0.0.1:9050", false);
        assert!(one.starts_with(dir.join(ROOT).join(TEMPORARY)));
        assert_eq!(one, tor("", "t2", "socks5://127.0.0.1:9050", false));
        for other in [tor("", "t1", "socks5://127.0.0.1:9150", false), tor("work", "t1", "socks5://127.0.0.1:9050", false), tor("", "t1", "socks5://127.0.0.1:9050", true)] {
            assert_ne!(one, other);
        }
        assert_ne!(tor("temp", "t1", "http://a:1", false), tor("temp", "t2", "http://a:1", false));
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
