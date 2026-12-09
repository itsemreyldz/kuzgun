//! Pairing from the phone: join the pairing window of the user's computer, or open one of its own
//! for the computer to join. The exchange itself is [`crate::sync`]; this is the socket work the
//! phone needs, with the same limits as the desktop: one exchange per window, a few wrong tries,
//! five minutes, and only addresses of this network.

use super::mobile::TabRecord;
use super::{count, now_ms, FfiResult, KuzgunCore, KuzgunError};
use crate::sync::{self, SyncReport};
use crate::Error;
use parking_lot::{Condvar, Mutex};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc,
};
use std::time::Duration;
use zeroize::Zeroizing;

const HOST_SECONDS: u64 = 5 * 60;
const MAX_FAILURES: u32 = 5;
const IO_TIMEOUT: Duration = Duration::from_secs(20);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(6);

/// What an exchange changed on this device.
#[derive(Debug, Clone, uniffi::Record)]
pub struct SyncOutcome {
    pub bookmarks_added: u32,
    pub bookmarks_updated: u32,
    pub bookmarks_removed: u32,
    pub passwords_added: u32,
    pub passwords_updated: u32,
    pub passwords_removed: u32,
    pub settings_changed: bool,
    pub theme_changed: bool,
    /// Pages open on the other device that are not open here.
    pub tabs: Vec<TabRecord>,
}

impl From<SyncReport> for SyncOutcome {
    fn from(r: SyncReport) -> Self {
        Self {
            bookmarks_added: count(r.bookmarks_added),
            bookmarks_updated: count(r.bookmarks_updated),
            bookmarks_removed: count(r.bookmarks_removed),
            passwords_added: count(r.passwords_added),
            passwords_updated: count(r.passwords_updated),
            passwords_removed: count(r.passwords_removed),
            settings_changed: r.settings_changed,
            theme_changed: r.theme_changed,
            tabs: r.tabs.into_iter().map(|t| TabRecord { url: t.url, title: t.title }).collect(),
        }
    }
}

/// What the phone shows while its pairing window is open.
#[derive(Debug, Clone, uniffi::Record)]
pub struct PairingOffer {
    /// `ip:port` other devices connect to.
    pub address: String,
    pub port: u16,
    /// The one-time code, for typing.
    pub code: String,
    /// What the QR code carries.
    pub link: String,
    pub expires_in_seconds: u32,
}

/// An open pairing window. It ends after one exchange, too many wrong tries, the time limit or `close`.
pub(super) struct Pairing {
    port: u16,
    closed: AtomicBool,
    stop: Mutex<Option<mpsc::Sender<()>>>,
    /// Why the window must end, when it did not end by an exchange.
    reason: Mutex<Option<KuzgunError>>,
    outcome: Mutex<Option<FfiResult<SyncOutcome>>>,
    finished: Condvar,
}

impl Pairing {
    /// Publishes the result. Only the accepting thread calls this, after it has let go of the socket,
    /// so whoever waits sees a window that is really closed.
    fn finish(&self, result: FfiResult<SyncOutcome>) {
        let mut slot = self.outcome.lock();
        if slot.is_none() {
            *slot = Some(result);
        }
        self.closed.store(true, Ordering::SeqCst);
        self.finished.notify_all();
        self.end();
    }

    /// Asks the window to end; the thread waiting for a connection is woken by a connection to itself.
    fn shut(&self, code: &str, detail: &str) {
        {
            let mut reason = self.reason.lock();
            if reason.is_none() {
                *reason = Some(failed(code, detail));
            }
        }
        self.closed.store(true, Ordering::SeqCst);
        let _ = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, self.port)), CONNECT_TIMEOUT);
    }

    fn why(&self) -> KuzgunError {
        self.reason.lock().take().unwrap_or_else(|| failed("closed", "the pairing window was closed"))
    }

    fn end(&self) {
        if let Some(stop) = self.stop.lock().take() {
            let _ = stop.send(());
        }
    }
}

fn failed(code: &str, detail: impl Into<String>) -> KuzgunError {
    KuzgunError::Failed { code: code.into(), detail: detail.into() }
}

/// One incoming connection; `Ok` means the exchange completed.
fn answer(core: &KuzgunCore, mut stream: TcpStream, code: &str) -> Result<SyncOutcome, Error> {
    if !sync::is_local_address(stream.peer_addr()?.ip()) {
        return Err(Error::Net("not a local peer".into()));
    }
    stream.set_read_timeout(Some(IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let report = sync::serve(&mut stream, code, |incoming| {
        let mut guard = core.vault.lock();
        let vault = guard.as_mut().ok_or_else(|| Error::Net("vault is locked".into()))?;
        let report = sync::merge(vault.data_mut(), incoming, now_ms());
        vault.save()?;
        Ok((sync::snapshot(vault.data(), 0, now_ms()), report))
    })?;
    Ok(report.into())
}

fn accept_loop(core: Arc<KuzgunCore>, pairing: Arc<Pairing>, listener: TcpListener, code: Zeroizing<String>) {
    let mut failures = 0;
    loop {
        let accepted = listener.accept();
        if pairing.closed.load(Ordering::SeqCst) || accepted.is_err() {
            drop(listener);
            let error = if accepted.is_err() { failed("network", "the pairing window could not listen") } else { pairing.why() };
            return pairing.finish(Err(error));
        }
        let Ok((stream, _)) = accepted else { continue };
        match answer(&core, stream, &code) {
            Ok(outcome) => {
                drop(listener);
                return pairing.finish(Ok(outcome));
            }
            Err(_) => {
                failures += 1;
                if failures >= MAX_FAILURES {
                    drop(listener);
                    return pairing.finish(Err(failed("sync_refused", "too many wrong attempts")));
                }
            }
        }
    }
}

impl KuzgunCore {
    /// Open the pairing window on `bind` and show `shown` to the other device.
    pub(super) fn open_pairing(self: &Arc<Self>, bind: Ipv4Addr, shown: std::net::IpAddr) -> FfiResult<PairingOffer> {
        if !self.is_unlocked() {
            return Err(failed("locked", "vault is locked"));
        }
        self.close_pairing();
        let listener = TcpListener::bind((bind, 0)).map_err(|e| failed("network", e.to_string()))?;
        let port = listener.local_addr().map_err(|e| failed("network", e.to_string()))?.port();
        let code = sync::new_code()?;
        let address = SocketAddr::new(shown, port);
        let offer = PairingOffer {
            address: address.to_string(),
            port,
            code: code.to_string(),
            link: sync::pairing_link(address, &code),
            expires_in_seconds: HOST_SECONDS as u32,
        };
        let (stop, stopped) = mpsc::channel();
        let pairing = Arc::new(Pairing {
            port,
            closed: AtomicBool::new(false),
            stop: Mutex::new(Some(stop)),
            reason: Mutex::new(None),
            outcome: Mutex::new(None),
            finished: Condvar::new(),
        });
        // Sleeps until closed or expired (no polling), then lets the window end.
        let watched = pairing.clone();
        std::thread::spawn(move || {
            // Told to stop because the exchange ended: nothing left to do.
            if matches!(stopped.recv_timeout(Duration::from_secs(HOST_SECONDS)), Err(mpsc::RecvTimeoutError::Timeout)) {
                watched.shut("expired", "the pairing window ran out of time");
            } else {
                watched.shut("closed", "the pairing window was closed");
            }
        });
        let (core, accepting) = (self.clone(), pairing.clone());
        std::thread::spawn(move || accept_loop(core, accepting, listener, code));
        *self.pairing.lock() = Some(pairing);
        Ok(offer)
    }

    pub(super) fn close_pairing(&self) {
        if let Some(pairing) = self.pairing.lock().take() {
            pairing.end();
        }
    }
}

#[uniffi::export]
impl KuzgunCore {
    /// Join the pairing window of another device (a pairing link, or `ip:port` and a typed code),
    /// send this vault and merge theirs. Blocking: call from a background thread.
    pub fn sync_join(&self, target: String, code: String) -> FfiResult<SyncOutcome> {
        let (address, code) = sync::parse_target(&target, &code)?;
        let mine = self.with_vault(|v| Ok(sync::snapshot(v.data(), 0, now_ms())))?;
        let mut stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(|e| failed("sync_unreachable", e.to_string()))?;
        stream.set_read_timeout(Some(IO_TIMEOUT)).map_err(|e| failed("sync_unreachable", e.to_string()))?;
        stream.set_write_timeout(Some(IO_TIMEOUT)).map_err(|e| failed("sync_unreachable", e.to_string()))?;
        // A host that does not accept the code just hangs up.
        let theirs = sync::request(&mut stream, &code, &mine).map_err(|e| failed("sync_refused", e.to_string()))?;
        let report = self.with_vault(|v| {
            let report = sync::merge(v.data_mut(), theirs, now_ms());
            v.save()?;
            Ok(report)
        })?;
        Ok(report.into())
    }

    /// Open this phone's pairing window for another device to join; one at a time.
    pub fn sync_host_open(self: Arc<Self>) -> FfiResult<PairingOffer> {
        self.open_pairing(Ipv4Addr::UNSPECIFIED, sync::lan_address())
    }

    /// Wait for the window to end: `Ok` after an exchange, an error for too many wrong tries, time
    /// running out or `sync_host_close`. Blocking: call from a background thread.
    pub fn sync_host_wait(&self) -> FfiResult<SyncOutcome> {
        let Some(pairing) = self.pairing.lock().clone() else {
            return Err(failed("closed", "no pairing window is open"));
        };
        let mut slot = pairing.outcome.lock();
        while slot.is_none() {
            pairing.finished.wait(&mut slot);
        }
        slot.take().unwrap_or_else(|| Err(failed("closed", "the pairing window was closed")))
    }

    pub fn sync_host_close(&self) {
        self.close_pairing();
    }
}

#[cfg(test)]
mod tests;
