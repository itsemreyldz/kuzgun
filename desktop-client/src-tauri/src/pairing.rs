//! Device sync commands: a direct exchange on the local network, and encrypted
//! `.kuzgun-sync` files. The protocol and the merge live in `core_vault::sync`.
//!
//! The listener exists only while the user keeps the pairing window open: it
//! stops after one successful exchange, after [`MAX_FAILURES`] failed ones,
//! after [`HOST_SECONDS`], on cancel and when the vault is locked.

use crate::{nearby, now_ms, tools, AppState, CmdError, CmdResult, VaultView};
use core_vault::{
    sync::{self, SyncReport},
    Error as CoreError,
};
use serde::Serialize;
use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use zeroize::Zeroizing;

const EVT_SYNC: &str = "kuzgun://sync";
const HOST_SECONDS: u64 = 5 * 60;
const MAX_FAILURES: u32 = 5;
const IO_TIMEOUT: Duration = Duration::from_secs(20);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(6);

/// A running pairing window; dropping it (or sending) closes the listener.
pub struct Host {
    stop: mpsc::Sender<()>,
    /// Withdrawn when the window closes.
    _announcement: Option<nearby::Announcement>,
}

impl Host {
    pub fn stop(self) {
        let _ = self.stop.send(());
    }
}

#[derive(Clone, Serialize)]
struct SyncEvent {
    /// `done`, `expired` or `failed` (too many wrong attempts).
    state: &'static str,
    report: Option<SyncReport>,
}

#[derive(Serialize)]
pub struct Offer {
    /// The name other devices see while searching.
    name: String,
    address: String,
    code: String,
    link: String,
    qr: tools::QrMatrix,
    expires_in: u64,
}

/// The address other devices on this network can reach us at. Connecting a UDP
/// socket only picks a route; nothing is sent.
fn lan_address() -> IpAddr {
    let route = || -> std::io::Result<IpAddr> {
        let socket = UdpSocket::bind("0.0.0.0:0")?;
        socket.connect("192.0.2.1:9")?;
        Ok(socket.local_addr()?.ip())
    };
    route().ok().filter(|ip| sync::is_local_address(*ip)).unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST))
}

pub(crate) fn listen() -> std::io::Result<(TcpListener, SocketAddr)> {
    // Test builds stay on this machine, so no firewall prompt appears.
    let (bind, shown) = if cfg!(feature = "e2e") {
        (Ipv4Addr::LOCALHOST, IpAddr::V4(Ipv4Addr::LOCALHOST))
    } else {
        (Ipv4Addr::UNSPECIFIED, lan_address())
    };
    let listener = TcpListener::bind((bind, 0))?;
    let port = listener.local_addr()?.port();
    Ok((listener, SocketAddr::new(shown, port)))
}

fn network_error(e: std::io::Error) -> CmdError {
    CmdError::new("sync_unreachable", e.to_string())
}

/// Merge what arrived into the open vault, save, and apply the side effects.
fn apply(app: &AppHandle, state: &AppState, incoming: sync::Snapshot) -> CmdResult<(SyncReport, VaultView)> {
    let (report, view) = state.edit(|data| Ok(sync::merge(data, incoming, now_ms())))?;
    state.mirror_settings(&view.data.settings);
    state.shield.set_exceptions(view.data.shield_exceptions.iter().cloned());
    tools::watch_games(app, state, view.data.settings.game_mode_auto);
    Ok((report, view))
}

fn full_snapshot(state: &AppState) -> CmdResult<sync::Snapshot> {
    state.with_vault(|v| Ok(sync::snapshot(v.data(), 0, now_ms())))
}

/// One incoming connection; `Ok` means the exchange completed.
fn answer(app: &AppHandle, mut stream: TcpStream, code: &str) -> Result<SyncReport, CoreError> {
    if !sync::is_local_address(stream.peer_addr()?.ip()) {
        return Err(CoreError::Net("not a local peer".into()));
    }
    stream.set_read_timeout(Some(IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let state = app.state::<AppState>();
    sync::serve(&mut stream, code, |incoming| {
        let (report, _) = apply(app, &state, incoming).map_err(|e| CoreError::Net(e.message))?;
        let reply = full_snapshot(&state).map_err(|e| CoreError::Net(e.message))?;
        Ok((reply, report))
    })
}

fn host_loop(app: AppHandle, listener: TcpListener, code: Zeroizing<String>, closed: Arc<AtomicBool>) {
    let mut failures = 0;
    let outcome = loop {
        let Ok((stream, _)) = listener.accept() else { break None };
        if closed.load(Ordering::SeqCst) {
            break None; // the watchdog woke us up
        }
        match answer(&app, stream, &code) {
            Ok(report) => break Some(SyncEvent { state: "done", report: Some(report) }),
            Err(_) => {
                failures += 1;
                if failures >= MAX_FAILURES {
                    break Some(SyncEvent { state: "failed", report: None });
                }
            }
        }
    };
    if let Some(event) = outcome {
        // The watchdog must not report "expired" after this.
        closed.store(true, Ordering::SeqCst);
        let state = app.state::<AppState>();
        if let Some(host) = state.sync_host.lock().take() {
            host.stop();
        }
        let _ = app.emit_to("main", EVT_SYNC, event);
    }
}

/// Open the pairing window and hand out the one-time code.
#[tauri::command]
pub async fn sync_host_start(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Offer> {
    state.with_vault(|_| Ok(()))?;
    stop_host(&state);
    let (listener, address) = listen().map_err(network_error)?;
    let port = address.port();
    let code = sync::new_code()?;
    let link = sync::pairing_link(address, &code);
    let mark = core_vault::crypto::random_bytes::<2>()?;
    let name = format!("KUZGUN-{:02X}{:02X}", mark[0], mark[1]);
    let announcement = nearby::announce(&name, address);
    let offer = Offer {
        name,
        address: address.to_string(),
        code: code.to_string(),
        qr: tools::qr_matrix(&link).map_err(CmdError::internal)?,
        link,
        expires_in: HOST_SECONDS,
    };

    let closed = Arc::new(AtomicBool::new(false));
    let (stop, stopped) = mpsc::channel();
    let (watch_closed, watch_app) = (closed.clone(), app.clone());
    // Sleeps until cancelled or expired (no polling), then unblocks `accept`.
    std::thread::spawn(move || {
        let expired = matches!(stopped.recv_timeout(Duration::from_secs(HOST_SECONDS)), Err(mpsc::RecvTimeoutError::Timeout));
        if !watch_closed.swap(true, Ordering::SeqCst) && expired {
            watch_app.state::<AppState>().sync_host.lock().take();
            let _ = watch_app.emit_to("main", EVT_SYNC, SyncEvent { state: "expired", report: None });
        }
        let _ = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), CONNECT_TIMEOUT);
    });
    std::thread::spawn(move || host_loop(app, listener, code, closed));
    *state.sync_host.lock() = Some(Host { stop, _announcement: announcement });
    Ok(offer)
}

pub fn stop_host(state: &AppState) {
    if let Some(host) = state.sync_host.lock().take() {
        host.stop();
    }
}

#[tauri::command]
pub fn sync_host_stop(state: State<'_, AppState>) {
    stop_host(&state);
}

#[derive(Serialize)]
pub struct Synced {
    report: SyncReport,
    view: VaultView,
}

/// Devices on this network that are waiting to be paired.
#[tauri::command]
pub async fn sync_discover(state: State<'_, AppState>) -> CmdResult<Vec<nearby::Device>> {
    state.with_vault(|_| Ok(()))?;
    tauri::async_runtime::spawn_blocking(nearby::search).await.map_err(CmdError::internal)
}

/// Join another device's pairing window.
#[tauri::command]
pub async fn sync_connect(app: AppHandle, state: State<'_, AppState>, target: String, code: String) -> CmdResult<Synced> {
    let (address, code) = sync::parse_target(&target, &code)?;
    let mine = full_snapshot(&state)?;
    let theirs = tauri::async_runtime::spawn_blocking(move || -> CmdResult<sync::Snapshot> {
        let mut stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(network_error)?;
        stream.set_read_timeout(Some(IO_TIMEOUT)).map_err(network_error)?;
        stream.set_write_timeout(Some(IO_TIMEOUT)).map_err(network_error)?;
        // A host that does not accept the code just hangs up.
        sync::request(&mut stream, &code, &mine).map_err(|e| CmdError::new("sync_refused", e.to_string()))
    })
    .await
    .map_err(CmdError::internal)??;
    let (report, view) = apply(&app, &state, theirs)?;
    Ok(Synced { report, view })
}

#[derive(Serialize)]
pub struct Exported {
    path: String,
    code: String,
}

/// Write an encrypted package. `None` if the user closed the file window.
#[tauri::command]
pub async fn sync_export(app: AppHandle, state: State<'_, AppState>, changes_only: bool) -> CmdResult<Option<Exported>> {
    state.with_vault(|_| Ok(()))?;
    let name = format!("kuzgun.{}", sync::PACKAGE_EXTENSION);
    let Some(path) = tools::pick_save(&app, &name, core_vault::lang::tr("KUZGUN eşitleme paketi"), sync::PACKAGE_EXTENSION).await else {
        return Ok(None);
    };
    let now = now_ms();
    let snapshot = state.with_vault(|v| {
        let since = if changes_only { v.data().last_sync_export_ms } else { 0 };
        Ok(sync::snapshot(v.data(), since, now))
    })?;
    let code = sync::new_code()?;
    let (key, target) = (code.clone(), path.clone());
    tauri::async_runtime::spawn_blocking(move || -> CmdResult<()> {
        let bytes = sync::write_package(&snapshot, &key)?;
        std::fs::write(target, bytes).map_err(|e| CmdError::new("io", e.to_string()))
    })
    .await
    .map_err(CmdError::internal)??;
    state.edit(|d| {
        d.last_sync_export_ms = now;
        Ok(())
    })?;
    Ok(Some(Exported { path: path.display().to_string(), code: code.to_string() }))
}

/// Choose a package to import; the code is asked for afterwards.
#[tauri::command]
pub async fn sync_pick_package(app: AppHandle) -> Option<String> {
    tools::pick_file(&app, core_vault::lang::tr("KUZGUN eşitleme paketi"), &[sync::PACKAGE_EXTENSION]).await.map(|p| p.display().to_string())
}

#[tauri::command]
pub async fn sync_import(app: AppHandle, state: State<'_, AppState>, path: String, code: String) -> CmdResult<Synced> {
    state.with_vault(|_| Ok(()))?;
    let code = Zeroizing::new(code);
    let incoming = tauri::async_runtime::spawn_blocking(move || -> CmdResult<sync::Snapshot> {
        let size = std::fs::metadata(&path).map_err(|e| CmdError::new("io", e.to_string()))?.len();
        if size > sync::MAX_PACKAGE_BYTES {
            return Err(CmdError::new("invalid_input", "the package is too large"));
        }
        let bytes = std::fs::read(&path).map_err(|e| CmdError::new("io", e.to_string()))?;
        sync::read_package(&bytes, &code).map_err(|e| match e {
            CoreError::Decrypt => CmdError::new("wrong_code", e.to_string()),
            other => other.into(),
        })
    })
    .await
    .map_err(CmdError::internal)??;
    let (report, view) = apply(&app, &state, incoming)?;
    Ok(Synced { report, view })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_listener_offers_a_local_address() {
        let (listener, address) = listen().unwrap();
        assert!(sync::is_local_address(address.ip()), "{address}");
        assert_eq!(address.port(), listener.local_addr().unwrap().port());
    }
}
