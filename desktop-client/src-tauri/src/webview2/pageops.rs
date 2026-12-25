//! One-off operations on a page: printing, suspending, scripts, dark mode, capture.

use super::*;

/// Write the page as it would print into `path`; `reply` says whether it worked.
pub fn print_pdf(platform: &PlatformWebview, path: &str, reply: Sender<bool>) {
    let done_reply = reply.clone();
    let done = PrintToPdfCompletedHandler::create(Box::new(move |result, ok| {
        let _ = done_reply.send(result.is_ok() && ok);
        Ok(())
    }));
    // SAFETY: called by `with_webview` on the owning thread.
    let started = unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_7>())
            .and_then(|core| core.PrintToPdf(&HSTRING::from(path), None, &done))
    };
    if started.is_err() {
        let _ = reply.send(false);
    }
}

/// Freeze a hidden page so it stops using the processor and gives memory back.
/// The engine wakes it the moment it is shown; a visible page is refused.
pub fn try_suspend(platform: &PlatformWebview, reply: Sender<bool>) {
    let done = TrySuspendCompletedHandler::create(Box::new(move |result, success| {
        let _ = reply.send(result.is_ok() && success);
        Ok(())
    }));
    // SAFETY: called by `with_webview` on the owning thread. On failure the sender is
    // dropped and the waiting command reports "not suspended".
    let _ = unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_3>())
            .and_then(|core| core.TrySuspend(&done))
    };
}

/// Send back the id of the process that draws this tab's page.
pub fn page_process(platform: &PlatformWebview, reply: Sender<u32>) {
    // SAFETY: called by `with_webview` on the owning thread; the collection and its
    // items are only used inside the completion callback on that same thread.
    let _ = unsafe { ask_process(platform, reply) };
}

pub(super) unsafe fn ask_process(platform: &PlatformWebview, reply: Sender<u32>) -> windows_core::Result<()> {
    let core = platform.controller().CoreWebView2()?;
    let mut frame = 0u32;
    core.cast::<ICoreWebView2_20>()?.FrameId(&mut frame)?;
    let environment = core.cast::<ICoreWebView2_2>()?.Environment()?.cast::<ICoreWebView2Environment13>()?;
    let done = GetProcessExtendedInfosCompletedHandler::create(Box::new(move |_, processes| {
        let Some(processes) = processes else { return Ok(()) };
        let mut count = 0u32;
        processes.Count(&mut count)?;
        for index in 0..count {
            let process = processes.GetValueAtIndex(index)?;
            let info = process.ProcessInfo()?;
            let mut kind = COREWEBVIEW2_PROCESS_KIND::default();
            info.Kind(&mut kind)?;
            // Only renderers draw frames.
            if kind != COREWEBVIEW2_PROCESS_KIND_RENDERER {
                continue;
            }
            // The iterator points into the list without holding it: the list must
            // outlive the walk, or the engine reads freed memory and the app dies.
            let list = process.AssociatedFrameInfos()?;
            let frames = list.GetIterator()?;
            let mut more = BOOL::default();
            frames.HasCurrent(&mut more)?;
            while more.as_bool() {
                let mut id = 0u32;
                frames.GetCurrent()?.cast::<ICoreWebView2FrameInfo2>()?.FrameId(&mut id)?;
                if id == frame {
                    let mut pid = 0i32;
                    info.ProcessId(&mut pid)?;
                    let _ = reply.send(pid as u32);
                    return Ok(());
                }
                frames.MoveNext(&mut more)?;
            }
        }
        Ok(())
    }));
    environment.GetProcessExtendedInfos(&done)
}

/// Memory a process holds for itself, in bytes.
pub fn process_memory(pid: u32) -> Option<u64> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    // SAFETY: the handle is closed before returning; the counters struct is the size passed.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut counters = PROCESS_MEMORY_COUNTERS_EX::default();
        let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let ok = K32GetProcessMemoryInfo(process, (&mut counters as *mut PROCESS_MEMORY_COUNTERS_EX).cast::<PROCESS_MEMORY_COUNTERS>(), size);
        let _ = CloseHandle(process);
        ok.as_bool().then_some(counters.PrivateUsage as u64)
    }
}

/// Load the page again through the engine, not through a script: a page whose process has
/// ended cannot run one, and the engine starts a new process for it.
pub fn reload(platform: &PlatformWebview) {
    // SAFETY: called by `with_webview` on the owning thread.
    let _ = unsafe { platform.controller().CoreWebView2().and_then(|core| core.Reload()) };
}

/// Silence one tab (the others keep playing).
pub fn set_muted(platform: &PlatformWebview, muted: bool) {
    // SAFETY: called by `with_webview` on the owning thread.
    let _ = unsafe {
        platform.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_8>()).and_then(|core| core.SetIsMuted(muted))
    };
}

pub fn title(platform: &PlatformWebview) -> Option<String> {
    // SAFETY: called by `with_webview` on the owning thread.
    unsafe { platform.controller().CoreWebView2().and_then(|core| wide_string(|p| core.DocumentTitle(p))).ok() }
}

pub(super) unsafe fn load_state(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let hooks = hooks.clone();
    let first = Cell::new(true);
    // The navigation begun last: only its end says that the page stays.
    let latest = std::rc::Rc::new(Cell::new(0u64));
    let begun = latest.clone();
    let mut token = 0i64;
    core.add_NavigationStarting(
        &webview2_com::NavigationStartingEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut id = 0;
            args.NavigationId(&mut id)?;
            begun.set(id);
            Ok(())
        })),
        &mut token,
    )?;
    core.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(move |webview, args| {
            let (Some(webview), Some(args)) = (webview, args) else { return Ok(()) };
            let source = wide_string(|p| webview.Source(p))?;
            if source == "about:blank" {
                return Ok(()); // the placeholder the pane is born with
            }
            let url = if panes::is_page_url(&source) { source } else { (hooks.top_url)() };
            let mut ok = BOOL::default();
            args.IsSuccess(&mut ok)?;
            let mut status = COREWEBVIEW2_WEB_ERROR_STATUS::default();
            args.WebErrorStatus(&mut status)?;
            match load_error_code(status).filter(|_| !ok.as_bool()) {
                Some(code) => (hooks.emit)(PaneEvent::LoadError { id: hooks.id.clone(), url, code: code.into() }),
                None => (hooks.emit)(PaneEvent::Loaded { id: hooks.id.clone() }),
            }
            let mut id = 0;
            args.NavigationId(&mut id)?;
            if !ok.as_bool() && latest.get() == id {
                (hooks.stayed)();
            }
            // Drop the about:blank entry so "back" never lands on an empty page.
            if first.replace(false) {
                webview.CallDevToolsProtocolMethod(
                    &HSTRING::from("Page.resetNavigationHistory"),
                    &HSTRING::from("{}"),
                    &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(()))),
                )?;
            }
            Ok(())
        })),
        &mut token,
    )
}

/// Run `script` in the page and send back its result as JSON.
pub fn evaluate(platform: &PlatformWebview, script: &str, reply: Sender<String>) {
    let done = ExecuteScriptCompletedHandler::create(Box::new(move |_, json| {
        let _ = reply.send(json);
        Ok(())
    }));
    // SAFETY: called by `with_webview` on the owning thread. On failure the sender is
    // dropped and the waiting command reports it.
    let _ = unsafe {
        platform.controller().CoreWebView2().and_then(|core| core.ExecuteScript(&HSTRING::from(script), &done))
    };
}

/// A DevTools protocol call whose JSON answer (or error) goes to `reply`.
/// Replace the page by an empty one. A page may ask before it is left; nobody is there to answer, so
/// the question is answered through the same protocol that heard it.
pub fn empty(platform: &PlatformWebview) {
    // SAFETY: called by `with_webview` on the owning thread.
    let Ok(core) = (unsafe { platform.controller().CoreWebView2() }) else { return };
    let asked = core.clone();
    on_devtools_event(platform, "Page.javascriptDialogOpening", move |_| tell(&asked, "Page.handleJavaScriptDialog", r#"{"accept":true}"#));
    tell(&core, "Page.enable", "{}");
    tell(&core, "Page.navigate", r#"{"url":"about:blank"}"#);
}

/// A protocol command whose answer does not matter.
fn tell(core: &ICoreWebView2, method: &str, params: &str) {
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
    // SAFETY: on the thread that owns `core`.
    let _ = unsafe { core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params), &done) };
}

pub fn devtools(platform: &PlatformWebview, method: &str, params: &str, reply: Sender<Result<String, String>>) {
    let done_reply = reply.clone();
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, json| {
        let _ = done_reply.send(match result {
            Ok(()) => Ok(json),
            Err(e) => Err(e.to_string()),
        });
        Ok(())
    }));
    // SAFETY: called by `with_webview` on the owning thread.
    let started = unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params), &done))
    };
    if let Err(e) = started {
        let _ = reply.send(Err(e.to_string()));
    }
}

/// Hear a DevTools protocol event of a page for as long as the page lives.
pub fn on_devtools_event(platform: &PlatformWebview, name: &str, heard: impl Fn(String) + 'static) -> bool {
    let handler = DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
        if let Some(args) = args {
            // SAFETY: reading the argument of the running event.
            heard(unsafe { wide_string(|p| args.ParameterObjectAsJson(p)) }?);
        }
        Ok(())
    }));
    let mut token = 0i64;
    // SAFETY: called by `with_webview` on the owning thread.
    unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.GetDevToolsProtocolEventReceiver(&HSTRING::from(name)))
            .and_then(|receiver| receiver.add_DevToolsProtocolEventReceived(&handler, &mut token))
            .is_ok()
    }
}

/// Which look this page's profile asks sites for: light, or whatever the system says.
pub fn prefer_light(platform: &PlatformWebview, on: bool) -> windows_core::Result<()> {
    let scheme = if on { COREWEBVIEW2_PREFERRED_COLOR_SCHEME_LIGHT } else { COREWEBVIEW2_PREFERRED_COLOR_SCHEME_AUTO };
    // SAFETY: called by `with_webview` on the owning thread.
    unsafe { platform.controller().CoreWebView2()?.cast::<ICoreWebView2_13>()?.Profile()?.SetPreferredColorScheme(scheme) }
}

/// The engine's auto dark mode: it recolours the page but not its pictures and video.
pub(super) unsafe fn engine_dark(core: &ICoreWebView2, on: bool) -> windows_core::Result<()> {
    core.CallDevToolsProtocolMethod(
        &HSTRING::from("Emulation.setAutoDarkModeOverride"),
        &HSTRING::from(if on { r#"{"enabled":true}"# } else { "{}" }),
        &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(()))),
    )
}

/// Register the document-start script that keeps this pane dark across navigations.
pub(super) unsafe fn keep_dark(core: &ICoreWebView2, pane: &str) -> windows_core::Result<()> {
    engine_dark(core, true)?;
    let key = pane.to_string();
    let done = AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(move |_, script_id| {
        DARK_SCRIPTS.with(|m| m.borrow_mut().insert(key, script_id));
        Ok(())
    }));
    core.AddScriptToExecuteOnDocumentCreated(&HSTRING::from(page_scripts::force_dark(true)), &done)
}

/// Switch forced dark mode now and for the pages this pane loads next.
pub fn set_force_dark(platform: &PlatformWebview, pane: &str, on: bool, reply: Sender<String>) {
    // SAFETY: called by `with_webview` on the owning thread.
    let _ = unsafe {
        platform.controller().CoreWebView2().and_then(|core| {
            if let Some(old) = DARK_SCRIPTS.with(|m| m.borrow_mut().remove(pane)) {
                core.RemoveScriptToExecuteOnDocumentCreated(&HSTRING::from(old))?;
            }
            if on {
                keep_dark(&core, pane)?;
            } else {
                engine_dark(&core, false)?;
            }
            Ok(())
        })
    };
    evaluate(platform, &page_scripts::force_dark(on), reply);
}

pub(super) fn read_stream(stream: &IStream) -> windows_core::Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut chunk = vec![0u8; 64 * 1024];
    // SAFETY: `chunk` outlives each call and its length is passed with it.
    unsafe {
        stream.Seek(0, STREAM_SEEK_SET, None)?;
        loop {
            let mut read = 0u32;
            stream.Read(chunk.as_mut_ptr().cast(), chunk.len() as u32, Some(&mut read)).ok()?;
            if read == 0 {
                return Ok(out);
            }
            out.extend_from_slice(&chunk[..read as usize]);
        }
    }
}

/// The icon the engine already holds for this page, as a PNG; nothing is fetched for it.
pub fn favicon(platform: &PlatformWebview, reply: Sender<Vec<u8>>) {
    let done = GetFaviconCompletedHandler::create(Box::new(move |result, stream| {
        result?;
        if let Some(stream) = stream {
            let _ = reply.send(read_stream(&stream)?);
        }
        Ok(())
    }));
    // SAFETY: called by `with_webview` on the owning thread. On failure the sender is
    // dropped and the waiting command reports "no icon".
    let _ = unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_15>())
            .and_then(|core| core.GetFavicon(COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG, &done))
    };
}

/// A PNG of what the page currently shows.
pub fn capture_png(platform: &PlatformWebview, reply: Sender<Result<Vec<u8>, String>>) {
    // SAFETY: an empty in-memory stream.
    let Some(stream) = (unsafe { SHCreateMemStream(None) }) else {
        let _ = reply.send(Err("no memory stream".into()));
        return;
    };
    let (written, sender) = (stream.clone(), reply.clone());
    let done = CapturePreviewCompletedHandler::create(Box::new(move |result| {
        let _ = sender.send(result.and_then(|()| read_stream(&written)).map_err(|e| e.to_string()));
        Ok(())
    }));
    // SAFETY: called by `with_webview` on the owning thread.
    let started = unsafe {
        platform.controller().CoreWebView2().and_then(|core| {
            core.CapturePreview(COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG, &stream, &done)
        })
    };
    if let Err(e) = started {
        let _ = reply.send(Err(e.to_string()));
    }
}

/// Ask WebView2 to trim a hidden page's memory (and restore it when shown).
pub fn set_memory_low(platform: &PlatformWebview, low: bool) {
    // SAFETY: called by `with_webview` on the owning thread.
    let _ = unsafe {
        platform.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_19>()).and_then(|core| {
            core.SetMemoryUsageTargetLevel(if low {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            })
        })
    };
}

/// `true` while the page is audibly playing something.
pub fn is_playing_audio(platform: &PlatformWebview) -> bool {
    let mut playing = BOOL::default();
    // SAFETY: called by `with_webview` on the owning thread.
    let read = unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_8>())
            .and_then(|core| core.IsDocumentPlayingAudio(&mut playing))
    };
    read.is_ok() && playing.as_bool()
}

/// Every process of the engine this page belongs to, with what each is for.
pub fn list_processes(platform: &PlatformWebview, reply: Sender<Vec<(u32, &'static str)>>) {
    // SAFETY: called by `with_webview` on the owning thread; the collection is only
    // used inside the completion callback on that same thread.
    let _ = unsafe {
        let done = GetProcessExtendedInfosCompletedHandler::create(Box::new(move |_, processes| {
            let Some(processes) = processes else { return Ok(()) };
            let mut count = 0u32;
            processes.Count(&mut count)?;
            let mut found = Vec::new();
            for index in 0..count {
                let info = processes.GetValueAtIndex(index)?.ProcessInfo()?;
                let (mut pid, mut kind) = (0i32, COREWEBVIEW2_PROCESS_KIND::default());
                info.ProcessId(&mut pid)?;
                info.Kind(&mut kind)?;
                let kind = match kind {
                    COREWEBVIEW2_PROCESS_KIND_BROWSER => "browser",
                    COREWEBVIEW2_PROCESS_KIND_RENDERER => "renderer",
                    COREWEBVIEW2_PROCESS_KIND_GPU => "gpu",
                    _ => "utility",
                };
                found.push((pid as u32, kind));
            }
            let _ = reply.send(found);
            Ok(())
        }));
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_2>())
            .and_then(|core| core.Environment())
            .and_then(|environment| environment.cast::<ICoreWebView2Environment13>())
            .and_then(|environment| environment.GetProcessExtendedInfos(&done))
    };
}

/// Processor time a process has used so far, in units of 100 ns.
pub fn process_time(pid: u32) -> Option<u64> {
    use windows::Win32::Foundation::{CloseHandle, FILETIME};
    use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    let ticks = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
    // SAFETY: the handle is closed before returning; the four out values outlive the call.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let (mut created, mut exited, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
        let ok = GetProcessTimes(process, &mut created, &mut exited, &mut kernel, &mut user);
        let _ = CloseHandle(process);
        ok.is_ok().then(|| ticks(kernel) + ticks(user))
    }
}
