//! Files the operating system hands to KUZGUN (a double click, "Open with").
//! Only these may be shown from the disk: every other `file:` address stays
//! refused, so no web page and nothing typed can reach local files.

use parking_lot::Mutex;
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Url};

const EVT_OPENED: &str = "kuzgun://opened";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Opened {
    /// A PDF or web page, shown in a tab.
    Page { url: String },
    /// An encrypted KUZGUN package, for the import panel.
    Package { path: String },
}

static ALLOWED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
static WAITING: Mutex<Vec<Opened>> = Mutex::new(Vec::new());

/// Is this exactly a file the user opened (any place within it)?
pub fn allowed(url: &Url) -> bool {
    let mut bare = url.clone();
    bare.set_fragment(None);
    url.scheme() == "file" && ALLOWED.lock().contains(bare.as_str())
}

fn recognise(path: &Path) -> Option<Opened> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    match extension.as_str() {
        "pdf" | "html" | "htm" => {
            let url = Url::from_file_path(path).ok()?.to_string();
            ALLOWED.lock().insert(url.clone());
            Some(Opened::Page { url })
        }
        "kuzgun-vault" => Some(Opened::Package { path: path.display().to_string() }),
        _ => None,
    }
}

/// Take the files out of a command line (the program name comes first). Returns
/// whether there were any.
pub fn receive(arguments: impl IntoIterator<Item = String>, folder: &Path) -> bool {
    let found: Vec<Opened> = arguments
        .into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| folder.join(PathBuf::from(a)))
        .filter(|p| p.is_file())
        .filter_map(|p| recognise(&p))
        .take(10)
        .collect();
    let any = !found.is_empty();
    WAITING.lock().extend(found);
    any
}

/// A second start of KUZGUN passed its command line on to this one.
pub fn received_while_running(app: &AppHandle, arguments: Vec<String>, folder: &Path) {
    if receive(arguments, folder) {
        let _ = app.emit(EVT_OPENED, ());
    }
}

/// What is waiting to be opened; asked once the vault is open.
#[tauri::command]
pub fn take_opened() -> Vec<Opened> {
    std::mem::take(&mut *WAITING.lock())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_files_handed_over_may_be_shown() {
        let dir = std::env::temp_dir().join(format!("kz-open-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["bir rapor.PDF", "sayfa.html", "yedek.kuzgun-vault", "not.txt", "gizli.html"] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }
        let arguments = ["kuzgun.exe", "--flag", "bir rapor.PDF", "sayfa.html", "yedek.kuzgun-vault", "not.txt", "yok.pdf", "https://a.example/x.pdf"];
        take_opened();
        assert!(receive(arguments.map(String::from), &dir));
        let waiting = take_opened();
        assert_eq!(waiting.len(), 3);
        let Opened::Page { url } = &waiting[0] else { panic!("{waiting:?}") };
        assert!(url.starts_with("file:///") && url.ends_with("bir%20rapor.PDF"), "{url}");
        assert!(matches!(&waiting[2], Opened::Package { path } if path.ends_with("yedek.kuzgun-vault")));
        assert!(take_opened().is_empty(), "taken once");

        let url = Url::parse(url).unwrap();
        assert!(allowed(&url));
        assert!(allowed(&Url::parse(&format!("{url}#page=3")).unwrap()));
        assert!(!allowed(&Url::from_file_path(dir.join("gizli.html")).unwrap()), "a neighbour is not opened with it");
        assert!(!allowed(&Url::from_file_path(dir.join("yedek.kuzgun-vault")).unwrap()));
        assert!(!receive(["kuzgun.exe".to_string()], &dir));
        let _ = std::fs::remove_dir_all(dir);
    }
}
