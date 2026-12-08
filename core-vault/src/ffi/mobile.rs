//! What the phone clients need beyond the vault itself: encrypted documents
//! (scanned pages, pages kept for offline reading) and the open tabs.

use super::{now_ms, FfiResult, KuzgunCore};
use crate::{blobs, library, migrator::SessionTab, records};

/// A kept document, without its key.
#[derive(Debug, Clone, uniffi::Record)]
pub struct DocumentRecord {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub added_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, uniffi::Record)]
pub struct TabRecord {
    pub url: String,
    pub title: String,
}

#[uniffi::export]
impl KuzgunCore {
    /// Newest first.
    pub fn documents(&self) -> FfiResult<Vec<DocumentRecord>> {
        self.with_vault(|v| {
            Ok(v.data()
                .documents
                .iter()
                .rev()
                .map(|d| DocumentRecord {
                    id: d.blob.id.clone(),
                    name: d.name.clone(),
                    mime: d.mime.clone(),
                    size: d.size,
                    added_ms: d.added_ms,
                })
                .collect())
        })
    }

    pub fn add_document(&self, name: String, mime: String, bytes: Vec<u8>) -> FfiResult<String> {
        let bytes = zeroize::Zeroizing::new(bytes);
        self.with_vault(|v| {
            let dir = v.dir().to_path_buf();
            let blob = blobs::seal(&dir, &bytes)?;
            let id = blob.id.clone();
            // A file the vault does not know about would stay on disk for ever.
            records::add_document(v.data_mut(), &name, &mime, bytes.len() as u64, blob, now_ms())
                .and_then(|_| v.save())
                .inspect_err(|_| blobs::remove(&dir, &id))?;
            Ok(id)
        })
    }

    pub fn open_document(&self, id: String) -> FfiResult<Vec<u8>> {
        self.with_vault(|v| {
            let document = records::document(v.data(), &id)?;
            Ok(blobs::open(v.dir(), &document.blob)?.to_vec())
        })
    }

    pub fn remove_document(&self, id: String) -> FfiResult<()> {
        self.with_vault(|v| {
            records::remove_document(v.data_mut(), &id);
            v.save()?;
            blobs::remove(v.dir(), &id);
            Ok(())
        })
    }

    /// Replace the tabs to come back to. The caller leaves private tabs out.
    pub fn save_session(&self, tabs: Vec<TabRecord>) -> FfiResult<()> {
        self.with_vault(|v| {
            let tabs = tabs
                .into_iter()
                .map(|t| SessionTab { url: t.url, title: t.title, ..Default::default() })
                .collect();
            library::set_session(v.data_mut(), tabs);
            v.save()?;
            Ok(())
        })
    }

    pub fn session(&self) -> FfiResult<Vec<TabRecord>> {
        self.with_vault(|v| Ok(v.data().session.iter().map(|t| TabRecord { url: t.url.clone(), title: t.title.clone() }).collect()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn documents_and_tabs_survive_a_lock() {
        let dir = tempfile::tempdir().unwrap();
        let core = KuzgunCore::new(dir.path().to_string_lossy().into_owned());
        core.create_vault("Zq7!mTr-4Vx#Lw9pRb2".into()).unwrap();

        let id = core.add_document("tarama.pdf".into(), "application/pdf".into(), b"%PDF-1.4 gizli".to_vec()).unwrap();
        core.save_session(vec![
            TabRecord { url: "https://a.example/".into(), title: "A".into() },
            TabRecord { url: "file:///etc/passwd".into(), title: "no".into() },
        ])
        .unwrap();
        core.lock();
        assert!(core.documents().is_err() && core.session().is_err() && core.open_document(id.clone()).is_err());

        core.unlock("Zq7!mTr-4Vx#Lw9pRb2".into()).unwrap();
        assert_eq!(core.documents().unwrap()[0].name, "tarama.pdf");
        assert_eq!(core.open_document(id.clone()).unwrap(), b"%PDF-1.4 gizli");
        assert_eq!(core.session().unwrap(), [TabRecord { url: "https://a.example/".into(), title: "A".into() }]);

        core.remove_document(id.clone()).unwrap();
        assert!(core.documents().unwrap().is_empty() && core.open_document(id).is_err());
    }
}
