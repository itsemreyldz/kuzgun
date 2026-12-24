use super::*;

#[test]
fn media_principals_are_local_and_unambiguous() {
    assert!(trusted("http://tauri.localhost/", false));
    assert!(trusted("http://localhost:5173/index.html", true));
    for raw in ["", "null", "about:srcdoc", "https://example.test", "http://localhost:5173/",
                "http://tauri.localhost.:81", "http://tauri.localhost@other.test/"] {
        assert!(!trusted(raw, false));
    }
}

#[test]
fn frame_destinations() {
    for raw in ["https://login.example/", "about:srcdoc", "about:blank", "blob:https://example.org/id"] {
        assert!(frame_allowed(raw));
    }
    for raw in ["unknown", "file:///C:/test", "http://tauri.localhost./", "https://ipc.localhost/",
                "kuzgun-cmd://invalid/", "mailto:a@example.org", "tauri://localhost/"] {
        assert!(!frame_allowed(raw));
    }
}

#[test]
fn only_foreign_documents_are_stopped_in_the_shell() {
    let (document, call) = (COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH);
    assert!(!foreign_document(document, "http://tauri.localhost/", false));
    for raw in ["", "https://example.test/", "http://ipc.localhost/vault_snapshot", "file:///C:/test"] {
        assert!(foreign_document(document, raw, false));
    }
    // The preflight and the call of a command are not documents.
    assert!(!foreign_document(call, "http://ipc.localhost/studio_save_recording", false));
}
