//! Why a download ended without its file, in the few words the interface can say something useful about.

use serde::Serialize;
use std::io;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Why {
    /// The drive is full.
    Full,
    /// The folder or drive is gone, or may not be written to.
    Disk,
    /// The file on the server is not the one that was started.
    Changed,
    /// The connection was lost, and this server does not hand out the rest.
    Cut,
    /// The server refused.
    Server,
}

impl From<&io::Error> for Why {
    fn from(e: &io::Error) -> Self {
        match e.kind() {
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => Why::Full,
            _ => Why::Disk,
        }
    }
}

/// The name of the message for a file that could not be moved to where it is kept.
pub fn code(e: &io::Error) -> &'static str {
    match e.kind() {
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "disk_full",
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory | io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => "folder_gone",
        _ => "io",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_drive_is_told_from_one_that_is_gone() {
        // What Windows says: 112 no space, 39 disk full, 3 no such path, 21 drive not ready, 5 refused.
        #[cfg(windows)]
        for (os, why, named) in [(112, Why::Full, "disk_full"), (39, Why::Full, "disk_full"), (3, Why::Disk, "folder_gone"), (5, Why::Disk, "folder_gone"), (21, Why::Disk, "io")] {
            let e = io::Error::from_raw_os_error(os);
            assert_eq!((Why::from(&e), code(&e)), (why, named), "{os}: {:?}", e.kind());
        }
        assert_eq!(code(&io::Error::from(io::ErrorKind::StorageFull)), "disk_full");
    }
}
