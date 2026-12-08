//! The engine process: unpacking its zip, starting it behind a random key on
//! this computer only, and making sure it never outlives KUZGUN.

use crate::{CmdError, CmdResult};
use core_vault::models::Hardware;
use parking_lot::Mutex;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

const PROGRAM: &str = "llama-server.exe";
const LOAD_TIMEOUT: Duration = Duration::from_secs(180);

struct Running {
    model: &'static str,
    child: Child,
    port: u16,
    key: String,
    ready: bool,
    /// Closing it ends the process, also if KUZGUN crashes.
    #[cfg(windows)]
    _job: Option<job::Job>,
}

static ENGINE: Mutex<Option<Running>> = Mutex::new(None);

fn failed(e: impl ToString) -> CmdError {
    CmdError::new("engine", e.to_string())
}

pub fn installed(folder: &Path) -> Option<PathBuf> {
    let here = folder.join(PROGRAM);
    if here.is_file() {
        return Some(here);
    }
    std::fs::read_dir(folder).ok()?.flatten().map(|e| e.path().join(PROGRAM)).find(|p| p.is_file())
}

/// Unpack beside the target and move in place, so a half-unpacked engine is never run.
pub fn unpack(zip: &Path, folder: &Path) -> CmdResult<()> {
    let fresh = folder.with_extension("new");
    let _ = std::fs::remove_dir_all(&fresh);
    let mut archive = zip::ZipArchive::new(std::fs::File::open(zip).map_err(failed)?).map_err(failed)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(failed)?;
        // `enclosed_name` is `None` for a path that would leave the folder.
        let name = entry.enclosed_name().ok_or_else(|| failed("a file in the engine points outside it"))?;
        let target = fresh.join(name);
        if entry.is_dir() {
            std::fs::create_dir_all(&target).map_err(failed)?;
            continue;
        }
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(failed)?;
        }
        std::io::copy(&mut entry, &mut std::fs::File::create(&target).map_err(failed)?).map_err(failed)?;
    }
    if installed(&fresh).is_none() {
        return Err(failed("the engine has no server in it"));
    }
    let _ = std::fs::remove_dir_all(folder);
    std::fs::rename(&fresh, folder).map_err(failed)
}

/// `(address, key)` once the engine answers.
pub fn running() -> Option<(String, String)> {
    ENGINE.lock().as_ref().filter(|r| r.ready).map(|r| (format!("http://127.0.0.1:{}", r.port), r.key.clone()))
}

pub fn running_model() -> Option<&'static str> {
    let mut engine = ENGINE.lock();
    // One that stopped by itself is not running.
    if engine.as_mut().is_some_and(|r| !matches!(r.child.try_wait(), Ok(None))) {
        *engine = None;
    }
    engine.as_ref().map(|r| r.model)
}

/// The engine's process, while it runs.
pub fn pid() -> Option<u32> {
    ENGINE.lock().as_ref().map(|r| r.child.id())
}

pub fn stop() {
    if let Some(mut running) = ENGINE.lock().take() {
        let _ = running.child.kill();
        let _ = running.child.wait();
    }
}

fn arguments(model: &Path, name: &str, port: u16, layers: u32) -> Vec<std::ffi::OsString> {
    let mut out: Vec<std::ffi::OsString> = vec!["-m".into(), model.into()];
    let rest = ["--alias", name, "--host", "127.0.0.1", "--port", &port.to_string(), "-c", "8192", "-ngl", &layers.to_string()];
    out.extend(rest.map(Into::into));
    out.extend(["--offline", "--no-ui", "--reasoning-budget", "0"].map(Into::into));
    out
}

/// Start the engine with `model` and wait until it has loaded it.
pub fn start(program: &Path, model: &Path, name: &'static str, layers: u32) -> CmdResult<()> {
    stop();
    let port = std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map_err(failed)?.port();
    let key: String = core_vault::crypto::random_bytes::<16>()?.iter().map(|b| format!("{b:02x}")).collect();
    let mut command = Command::new(program);
    command
        .args(arguments(model, name, port, layers))
        // Not on the command line, where other programs could read it.
        .env("LLAMA_API_KEY", &key)
        .current_dir(program.parent().unwrap_or(Path::new(".")))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // no console window
    let child = command.spawn().map_err(failed)?;
    #[cfg(windows)]
    let job = job::Job::holding(&child);
    let id = child.id();
    *ENGINE.lock() = Some(Running {
        model: name,
        child,
        port,
        key,
        ready: false,
        #[cfg(windows)]
        _job: job,
    });

    let agent = ureq::Agent::new_with_config(ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(3))).proxy(None).build());
    let since = Instant::now();
    loop {
        {
            let mut engine = ENGINE.lock();
            // Stopped (lock, game) or replaced while loading.
            let Some(running) = engine.as_mut().filter(|r| r.child.id() == id) else { return Err(CmdError::new("cancelled", "stopped")) };
            if !matches!(running.child.try_wait(), Ok(None)) {
                *engine = None;
                return Err(failed("the engine closed while loading"));
            }
        }
        if agent.get(format!("http://127.0.0.1:{port}/health")).call().is_ok_and(|r| r.status() == 200) {
            if let Some(running) = ENGINE.lock().as_mut().filter(|r| r.child.id() == id) {
                running.ready = true;
            }
            return Ok(());
        }
        if since.elapsed() > LOAD_TIMEOUT {
            stop();
            return Err(failed("the model took too long to load"));
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

pub fn hardware() -> Hardware {
    let cores = std::thread::available_parallelism().map(|n| n.get() as u32).unwrap_or(1);
    #[cfg(windows)]
    {
        use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE};
        use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut memory = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
        // SAFETY: the structure carries its own size.
        let ram_mb = if unsafe { GlobalMemoryStatusEx(&mut memory) }.is_ok() { memory.ullTotalPhys >> 20 } else { 0 };
        // SAFETY: plain COM calls; each result is checked.
        let vram_mb = unsafe {
            CreateDXGIFactory1::<IDXGIFactory1>()
                .map(|factory| {
                    (0..)
                        .map_while(|i| factory.EnumAdapters1(i).ok())
                        .filter_map(|a| a.GetDesc1().ok())
                        .filter(|d| d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0)
                        .map(|d| d.DedicatedVideoMemory as u64 >> 20)
                        .max()
                        .unwrap_or(0)
                })
                .unwrap_or(0)
        };
        Hardware { ram_mb, vram_mb, cores }
    }
    #[cfg(not(windows))]
    Hardware { ram_mb: 0, vram_mb: 0, cores }
}

#[cfg(windows)]
mod job {
    use std::os::windows::io::AsRawHandle;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    pub struct Job(isize);

    impl Job {
        pub fn holding(child: &std::process::Child) -> Option<Job> {
            // SAFETY: a fresh job object; the limits structure is passed with its size.
            unsafe {
                let handle = CreateJobObjectW(None, PCWSTR::null()).ok()?;
                let job = Job(handle.0 as isize);
                let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
                limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                SetInformationJobObject(handle, JobObjectExtendedLimitInformation, std::ptr::from_ref(&limits).cast(), std::mem::size_of_val(&limits) as u32).ok()?;
                AssignProcessToJobObject(handle, HANDLE(child.as_raw_handle())).ok()?;
                Some(job)
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: the handle is ours and closed once.
            let _ = unsafe { CloseHandle(HANDLE(self.0 as *mut _)) };
        }
    }
}

#[cfg(test)]
mod tests;
