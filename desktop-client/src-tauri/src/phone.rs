//! Phone bridge: hand one file or text to a phone on the same network. A tiny web
//! server answers a single random address, shown as a QR code. It closes after
//! the first complete download, after five minutes, when the window is closed or
//! when the vault is locked. The transfer is not encrypted: a phone's browser
//! needs a certificate for that, and a device on your desk has none.

use std::{
    fs::File,
    io::{BufRead, BufReader, Read, Write},
    net::{IpAddr, Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket},
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, Instant},
};

use core_vault::{crypto::random_bytes, sync::is_local_address};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::{downloads, panes, tools, AppState, CmdError, CmdResult};

const EVT_PHONE: &str = "kuzgun://phone";
const OPEN_FOR: Duration = Duration::from_secs(5 * 60);
const IO_TIMEOUT: Duration = Duration::from_secs(30);
/// Largest file that can be dropped on the window (a chosen file has no limit).
const MAX_DROPPED: usize = 200 * 1024 * 1024;
const MAX_TEXT: usize = 100_000;

/// Which offer is current; an older server notices and stops.
static CURRENT: AtomicU64 = AtomicU64::new(0);
/// The offer being served, 0 when the door is shut.
static SERVING: AtomicU64 = AtomicU64::new(0);

/// Whether a phone can reach this computer right now.
pub fn serving() -> bool {
    let serving = SERVING.load(Ordering::SeqCst);
    serving != 0 && serving == CURRENT.load(Ordering::SeqCst)
}

enum Content {
    File(PathBuf),
    Bytes(Vec<u8>),
}

struct Parcel {
    name: String,
    kind: &'static str,
    content: Content,
}

impl Parcel {
    fn len(&self) -> std::io::Result<u64> {
        Ok(match &self.content {
            Content::File(path) => std::fs::metadata(path)?.len(),
            Content::Bytes(bytes) => bytes.len() as u64,
        })
    }
}

#[derive(Serialize)]
pub struct Offer {
    url: String,
    name: String,
    size: u64,
    qr: tools::QrMatrix,
    expires_in: u64,
}

fn percent(name: &str) -> String {
    name.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-._".contains(&b) { char::from(b).to_string() } else { format!("%{b:02X}") })
        .collect()
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%').then(|| text.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(h, 16).ok());
        match hex {
            Some(b) => {
                out.push(b);
                i += 3;
            }
            None => {
                out.push(bytes[i]);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn lan_address() -> IpAddr {
    // Connecting a UDP socket only picks a route; nothing is sent.
    let route = || -> std::io::Result<IpAddr> {
        let socket = UdpSocket::bind("0.0.0.0:0")?;
        socket.connect("192.0.2.1:9")?;
        Ok(socket.local_addr()?.ip())
    };
    route().ok().filter(|ip| is_local_address(*ip)).unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST))
}

/// Answer one connection. `Ok(true)` means the whole parcel was delivered.
fn answer(stream: &mut TcpStream, path: &str, parcel: &Parcel) -> std::io::Result<bool> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(IO_TIMEOUT))?;
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let mut reader = BufReader::new(stream.try_clone()?.take(8 * 1024));
    let mut first = String::new();
    reader.read_line(&mut first)?;
    let mut line = String::new();
    while reader.read_line(&mut line)? > 2 {
        line.clear();
    }
    let mut parts = first.split_whitespace();
    let (method, asked) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
    if asked != path || !matches!(method, "GET" | "HEAD") {
        stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
        return Ok(false);
    }
    let size = parcel.len()?;
    write!(
        stream,
        "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {size}\r\nContent-Disposition: attachment; filename*=UTF-8''{}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        parcel.kind,
        percent(&parcel.name),
    )?;
    if method == "HEAD" {
        return Ok(false);
    }
    let sent = match &parcel.content {
        Content::File(file) => std::io::copy(&mut File::open(file)?.take(size), stream)?,
        Content::Bytes(bytes) => {
            stream.write_all(bytes)?;
            bytes.len() as u64
        }
    };
    stream.flush()?;
    Ok(sent == size)
}

/// Serve until the parcel is delivered, the time is up or a newer offer (or
/// `stop`) takes over. Answers `true` for a delivery, `false` for an expiry.
fn serve(listener: &TcpListener, path: &str, parcel: &Parcel, generation: u64, open_for: Duration) -> Option<bool> {
    let until = Instant::now() + open_for;
    listener.set_nonblocking(true).ok()?;
    while CURRENT.load(Ordering::SeqCst) == generation {
        if Instant::now() >= until {
            return Some(false);
        }
        match listener.accept() {
            Ok((mut stream, peer)) if is_local_address(peer.ip()) => {
                if matches!(answer(&mut stream, path, parcel), Ok(true)) {
                    return Some(true);
                }
            }
            Ok(_) => {}
            // Only while the user is waiting for the phone; at most five minutes.
            Err(_) => std::thread::sleep(Duration::from_millis(150)),
        }
    }
    None
}

pub fn stop() {
    CURRENT.fetch_add(1, Ordering::SeqCst);
}

fn offer(app: AppHandle, parcel: Parcel) -> CmdResult<Offer> {
    // Test builds stay on this machine, so no firewall prompt appears.
    let (bind, shown) = if cfg!(feature = "e2e") {
        (Ipv4Addr::LOCALHOST, IpAddr::V4(Ipv4Addr::LOCALHOST))
    } else {
        (Ipv4Addr::UNSPECIFIED, lan_address())
    };
    let listener = TcpListener::bind((bind, 0)).map_err(CmdError::internal)?;
    let address = SocketAddr::new(shown, listener.local_addr().map_err(CmdError::internal)?.port());
    let token: String = random_bytes::<12>()?.iter().map(|b| format!("{b:02x}")).collect();
    let path = format!("/{token}");
    let url = format!("http://{address}{path}");
    let offer = Offer {
        qr: tools::qr_matrix(&url).map_err(CmdError::internal)?,
        url,
        name: parcel.name.clone(),
        size: parcel.len().map_err(CmdError::internal)?,
        expires_in: OPEN_FOR.as_secs(),
    };
    let generation = CURRENT.fetch_add(1, Ordering::SeqCst) + 1;
    let app = Arc::new(app);
    SERVING.store(generation, Ordering::SeqCst);
    std::thread::spawn(move || {
        let ended = serve(&listener, &path, &parcel, generation, OPEN_FOR);
        let _ = SERVING.compare_exchange(generation, 0, Ordering::SeqCst, Ordering::SeqCst);
        if let Some(sent) = ended {
            let _ = app.emit_to(panes::MAIN_LABEL, EVT_PHONE, if sent { "sent" } else { "expired" });
        }
    });
    Ok(offer)
}

/// Choose a file to hand over; nothing if the window was closed.
#[tauri::command]
pub async fn phone_pick(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Option<Offer>> {
    state.with_vault(|_| Ok(()))?;
    let Some(path) = tools::pick_file(&app, core_vault::lang::tr("Telefona gönderilecek dosya"), &["*"]).await else { return Ok(None) };
    if !path.is_file() {
        return Err(CmdError::new("invalid_input", "not a file"));
    }
    let name = downloads::sanitize_file_name(&path.file_name().unwrap_or_default().to_string_lossy());
    offer(app, Parcel { name, kind: "application/octet-stream", content: Content::File(path) }).map(Some)
}

/// A file dropped on the window: its bytes are the request body, its name a header.
#[tauri::command]
pub async fn phone_drop(app: AppHandle, state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> CmdResult<Offer> {
    state.with_vault(|_| Ok(()))?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err(CmdError::new("invalid_input", "expected the file's bytes"));
    };
    if bytes.len() > MAX_DROPPED {
        return Err(CmdError::new("invalid_input", "the file is too large to drop; choose it instead"));
    }
    let name = request.headers().get("x-file-name").and_then(|v| v.to_str().ok()).map(percent_decode).unwrap_or_default();
    let parcel = Parcel { name: downloads::sanitize_file_name(&name), kind: "application/octet-stream", content: Content::Bytes(bytes.clone()) };
    offer(app, parcel)
}

#[tauri::command]
pub async fn phone_text(app: AppHandle, state: State<'_, AppState>, text: String) -> CmdResult<Offer> {
    state.with_vault(|_| Ok(()))?;
    if text.trim().is_empty() || text.len() > MAX_TEXT {
        return Err(CmdError::new("invalid_input", "the text is empty or too long"));
    }
    offer(app, Parcel { name: "kuzgun-metin.txt".into(), kind: "text/plain; charset=utf-8", content: Content::Bytes(text.into_bytes()) })
}

#[tauri::command]
pub fn phone_stop() {
    stop();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn get(address: SocketAddr, line: &str) -> String {
        let mut stream = TcpStream::connect(address).unwrap();
        write!(stream, "{line} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let mut out = String::new();
        stream.read_to_string(&mut out).unwrap();
        out
    }

    #[test]
    fn hands_the_parcel_over_once_and_only_at_its_address() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let parcel = Parcel { name: "Şiir defteri.txt".into(), kind: "text/plain", content: Content::Bytes(b"merhaba".to_vec()) };
        let generation = CURRENT.fetch_add(1, Ordering::SeqCst) + 1;
        let server = std::thread::spawn(move || serve(&listener, "/gizli", &parcel, generation, Duration::from_secs(20)));
        assert!(get(address, "GET /baska").starts_with("HTTP/1.1 404"));
        assert!(get(address, "POST /gizli").starts_with("HTTP/1.1 404"));
        assert!(!get(address, "HEAD /gizli").contains("merhaba"), "a look is not a download");
        let got = get(address, "GET /gizli");
        assert!(got.contains("filename*=UTF-8''%C5%9Eiir%20defteri.txt") && got.ends_with("merhaba"), "{got}");
        assert_eq!(server.join().unwrap(), Some(true));
        assert!(TcpStream::connect_timeout(&address, Duration::from_secs(1)).is_err(), "the door is shut");

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let parcel = Parcel { name: "a".into(), kind: "text/plain", content: Content::Bytes(vec![1]) };
        let generation = CURRENT.fetch_add(1, Ordering::SeqCst) + 1;
        assert_eq!(serve(&listener, "/x", &parcel, generation, Duration::from_millis(10)), Some(false));
        assert_eq!(percent_decode("a%20b%zz%"), "a b%zz%");
    }
}
