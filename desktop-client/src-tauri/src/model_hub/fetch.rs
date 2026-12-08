//! One pinned file, fetched in one stream that can be picked up again: what has
//! arrived stays in `<name>.part` until size and SHA-256 are right.

use crate::{downloads, CmdError, CmdResult};
use core_vault::models::Download;
use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

pub fn part_of(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".part");
    name.into()
}

/// Only `https`, also after redirects. No cookies are kept.
pub fn agent() -> ureq::Agent {
    let config = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .https_only(!cfg!(test))
        .http_status_as_error(false)
        .build();
    ureq::Agent::new_with_config(config)
}

fn failed(e: impl ToString) -> CmdError {
    CmdError::new("network", e.to_string())
}

fn disk(e: std::io::Error) -> CmdError {
    CmdError::new("io", e.to_string())
}

pub fn fetch(agent: &ureq::Agent, wanted: &Download, path: &Path, cancel: &AtomicBool, progress: &mut dyn FnMut(u64)) -> CmdResult<()> {
    if path.is_file() {
        progress(wanted.bytes);
        return Ok(());
    }
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder).map_err(disk)?;
    }
    let part = part_of(path);
    let mut have = std::fs::metadata(&part).map(|d| d.len()).unwrap_or(0);
    if have > wanted.bytes {
        have = 0;
    }
    if have < wanted.bytes {
        let mut request = agent.get(wanted.url);
        if have > 0 {
            request = request.header("range", format!("bytes={have}-"));
        }
        let mut response = request.call().map_err(failed)?;
        let status = response.status().as_u16();
        let resumed = status == 206
            && response.headers().get("content-range").and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with(&format!("bytes {have}-")));
        if !resumed {
            if status != 200 {
                return Err(failed(format!("the server answered {status}")));
            }
            have = 0;
        }
        let mut file = OpenOptions::new().create(true).write(true).append(resumed).truncate(!resumed).open(&part).map_err(disk)?;
        let mut body = response.body_mut().with_config().limit(u64::MAX).reader();
        let mut chunk = vec![0u8; 256 * 1024];
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err(CmdError::new("cancelled", "stopped"));
            }
            // A broken connection keeps what came: the next try goes on from there.
            let read = body.read(&mut chunk).map_err(failed)?;
            if read == 0 {
                break;
            }
            have += read as u64;
            if have > wanted.bytes {
                drop(file);
                let _ = std::fs::remove_file(&part);
                return Err(CmdError::new("checksum", "the file is larger than it should be"));
            }
            file.write_all(&chunk[..read]).map_err(disk)?;
            progress(have);
        }
        file.sync_all().map_err(disk)?;
    }
    if have != wanted.bytes {
        return Err(failed("the file did not arrive whole"));
    }
    progress(have);
    if downloads::sha256_of(&part).map_err(disk)? != wanted.sha256 {
        let _ = std::fs::remove_file(&part);
        return Err(CmdError::new("checksum", "the file does not match its checksum"));
    }
    std::fs::rename(&part, path).map_err(disk)
}

#[cfg(test)]
mod tests;
