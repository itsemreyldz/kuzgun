//! The icon beside the clock: bring the window forward, a new tab, a private window,
//! lock the vault, quit. The window's own close button still closes KUZGUN.

use crate::panes::MAIN_LABEL;
use core_vault::lang;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

/// Entries the interface carries out arrive here.
const EVT_TRAY: &str = "kuzgun://tray";
pub(crate) const ID: &str = "kuzgun";

/// The researcher's state, shown (not clickable) above "quit".
pub(crate) const RESEARCH_OFF: &str = "Gece araştırmacısı: kapalı";
pub(crate) const RESEARCH_WAITING: &str = "Gece araştırmacısı: bekliyor";
pub(crate) const RESEARCH_WORKING: &str = "Gece araştırmacısı: çalışıyor";
pub(crate) const RESEARCH_REPORT: &str = "Gece araştırmacısı: yeni rapor var";

/// Menu entries: id and Turkish text, which is the key of the shell's dictionary.
const ENTRIES: [(&str, &str); 5] = [
    ("show", "KUZGUN’u göster"),
    ("new-tab", "Yeni sekme"),
    ("private", "Gizli pencere"),
    ("lock", "Kasayı kilitle"),
    ("quit", "Çıkış"),
];

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    for (id, text) in ENTRIES {
        if id == "quit" {
            let status = app.try_state::<crate::AppState>().map_or(RESEARCH_OFF, |s| crate::research::status(&s));
            menu.append(&MenuItem::with_id(app, "research", lang::tr(status), false, None::<&str>)?)?;
        }
        menu.append(&MenuItem::with_id(app, id, lang::tr(text), true, None::<&str>)?)?;
    }
    Ok(menu)
}

pub(crate) fn start(app: &AppHandle) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id(ID)
        .tooltip("KUZGUN")
        .menu(&menu(app)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| act(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// The language changed.
pub(crate) fn relabel(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(ID), menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_LABEL) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub(crate) fn act(app: &AppHandle, id: &str) {
    match id {
        // Through the event loop, so that copied secrets and unsaved downloads are wiped.
        "quit" => app.exit(0),
        "show" => show(app),
        // Locking must not bring the window up in front of whoever is there.
        "lock" => {
            let _ = app.emit_to(MAIN_LABEL, EVT_TRAY, id);
        }
        other => {
            show(app);
            let _ = app.emit_to(MAIN_LABEL, EVT_TRAY, other);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_entry_is_translated_into_every_language() {
        for text in ENTRIES.map(|(_, text)| text).into_iter().chain([RESEARCH_OFF, RESEARCH_WAITING, RESEARCH_WORKING, RESEARCH_REPORT]) {
            for code in lang::CODES.into_iter().skip(1) {
                assert_ne!(lang::translate(code, text), text, "{code}: {text}");
            }
        }
    }
}
