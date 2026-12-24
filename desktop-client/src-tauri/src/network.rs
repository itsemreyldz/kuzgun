//! Public Wi-Fi: while this PC is on an open wireless network, unencrypted pages
//! are held back (see `guards`). Windows reports network changes as events, so
//! nothing is polled.

use tauri::{AppHandle, Emitter, Manager, State};

use crate::{panes, AppState};

const EVT_NETWORK: &str = "kuzgun://network";

/// Open means anyone in range can join and listen: no password on the network.
#[cfg(all(windows, not(feature = "e2e")))]
fn open_wifi() -> bool {
    use windows::Networking::Connectivity::{NetworkAuthenticationType, NetworkInformation};
    let Ok(profile) = NetworkInformation::GetInternetConnectionProfile() else { return false };
    profile.IsWlanConnectionProfile().unwrap_or(false)
        && profile
            .NetworkSecuritySettings()
            .and_then(|s| s.NetworkAuthenticationType())
            .is_ok_and(|a| a == NetworkAuthenticationType::Open80211 || a == NetworkAuthenticationType::None)
}

// Test builds say what network they are on (`e2e_network`).
#[cfg(feature = "e2e")]
pub static TEST_OPEN_WIFI: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(feature = "e2e")]
fn open_wifi() -> bool {
    TEST_OPEN_WIFI.load(std::sync::atomic::Ordering::SeqCst)
}

#[cfg(all(not(windows), not(feature = "e2e")))]
fn open_wifi() -> bool {
    false
}

pub fn refresh(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let open = open_wifi();
    state.panes.guards.set_open_network(open);
    if open {
        crate::phone::stop();
    }
    crate::page_commands::resume_interrupted(app);
    let _ = app.emit_to(panes::MAIN_LABEL, EVT_NETWORK, open);
}

pub fn start(app: &AppHandle) {
    #[cfg(all(windows, not(feature = "e2e")))]
    {
        use windows::Networking::Connectivity::{NetworkInformation, NetworkStatusChangedEventHandler};
        let handle = app.clone();
        // The registration lasts as long as the process.
        let _ = NetworkInformation::NetworkStatusChanged(&NetworkStatusChangedEventHandler::new(move |_| {
            refresh(&handle);
            Ok(())
        }));
    }
    refresh(app);
}

/// Whether the network in use is open to anyone.
#[tauri::command]
pub fn network_open(state: State<'_, AppState>) -> bool {
    state.panes.guards.open_network()
}
