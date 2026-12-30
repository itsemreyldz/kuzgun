//! Downloads started by a page.

use super::*;
use crate::downloads::why::Why;

thread_local! {
    /// Paused by the user or the lock, not by the throttle.
    pub(super) static PAUSED: RefCell<std::collections::HashSet<u64>> = RefCell::default();
}

pub fn pause_download(id: u64) {
    if let Some(op) = OPERATIONS.with(|m| m.borrow().get(&id).cloned()) {
        PAUSED.with(|p| p.borrow_mut().insert(id));
        // SAFETY: the COM object belongs to this (main) thread.
        let _ = unsafe { op.Pause() };
    }
}

/// The end of [`pause_download`].
pub fn release_download(id: u64) {
    PAUSED.with(|p| p.borrow_mut().remove(&id));
    THROTTLES.with(|m| m.borrow_mut().remove(&id));
    resume_download(id);
}

/// The speed a running full-screen game leaves to downloads.
fn game_limit(hooks: &Shared) -> Option<u64> {
    hooks.pulse.active().then_some(DOWNLOAD_LIMIT)
}

/// Bytes on disk and the announced size (0 when the server did not say).
fn counted(operation: &ICoreWebView2DownloadOperation) -> windows_core::Result<(u64, u64)> {
    let (mut received, mut total) = (0i64, 0i64);
    // SAFETY: both only write to the integer they are given.
    unsafe {
        operation.BytesReceived(&mut received)?;
        operation.TotalBytesToReceive(&mut total)?;
    }
    Ok((received.max(0) as u64, total.max(0) as u64))
}

/// The engine's reason, where there is something useful to say about it.
fn reason_of(reason: COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON) -> Option<Why> {
    match reason {
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_NO_SPACE => Some(Why::Full),
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_FAILED | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_ACCESS_DENIED | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_FILE_NAME_TOO_LONG => Some(Why::Disk),
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NETWORK_FAILED
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NETWORK_TIMEOUT
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NETWORK_DISCONNECTED
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_NETWORK_SERVER_DOWN
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_NO_RANGE => Some(Why::Cut),
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_FAILED
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_BAD_CONTENT
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_UNAUTHORIZED
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_FORBIDDEN
        | COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_UNEXPECTED_RESPONSE => Some(Why::Server),
        COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_SERVER_CONTENT_LENGTH_MISMATCH => Some(Why::Changed),
        _ => None,
    }
}

pub(super) unsafe fn downloads(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let core4: ICoreWebView2_4 = core.cast()?;
    let hooks = hooks.clone();
    let mut token = 0i64;
    core4.add_DownloadStarting(
        &DownloadStartingEventHandler::create(Box::new(move |webview, args| {
            let Some(args) = args else { return Ok(()) };
            args.SetHandled(true)?; // our UI replaces the built-in download flyout
            let operation = args.DownloadOperation()?;
            let suggested = wide_string(|p| args.ResultFilePath(p))?;
            let file_name = suggested.rsplit(['\\', '/']).next().unwrap_or_default().to_string();
            if core_vault::protect::deceptive_file_name(&file_name) {
                args.SetCancel(true)?;
                (hooks.emit)(PaneEvent::Refused { id: hooks.id.clone(), file_name });
                return keep_document(webview, &hooks);
            }
            let uri = wide_string(|p| operation.Uri(p))?;
            let (mut total, mut already) = (0i64, 0i64);
            operation.TotalBytesToReceive(&mut total)?;
            operation.BytesReceived(&mut already)?;
            let host = tauri::Url::parse(&uri).ok().and_then(|u| u.host_str().map(String::from)).unwrap_or_default();

            let (id, path) = match hooks.downloads.continuation(&hooks.id, &uri, already.max(0) as u64) {
                Some(same) => same,
                None => {
                    let Ok(new) = hooks.downloads.begin(&hooks.id, &suggested, &host, total.max(0) as u64) else {
                        (hooks.downloads_changed)();
                        args.SetCancel(true)?;
                        return keep_document(webview, &hooks);
                    };
                    hooks.downloads.set_source(new.0, &uri, hooks.ephemeral);
                    (hooks.download_begun)(new.0);
                    new
                }
            };
            let failed_start = || {
                THROTTLES.with(|m| m.borrow_mut().remove(&id));
                if hooks.downloads.finish(id, DownloadState::Failed) {
                    (hooks.downloads_changed)();
                }
                args.SetCancel(true)?;
                keep_document(webview.clone(), &hooks)
            };
            if args.SetResultFilePath(&HSTRING::from(path.as_os_str())).is_err() {
                return failed_start();
            }
            // Count from the first byte: progress events are about half a second apart.
            if hooks.downloads.limit(game_limit(&hooks)).is_some() {
                THROTTLES.with(|m| m.borrow_mut().insert(id, Throttle::new(Instant::now(), 0)));
            }

            let mut token = 0i64;
            let progress = hooks.clone();
            let progress_hook = operation.add_BytesReceivedChanged(
                &BytesReceivedChangedEventHandler::create(Box::new(move |operation, _| {
                    let Some(operation) = operation else { return Ok(()) };
                    let (received, total) = counted(&operation)?;
                    if progress.downloads.progress(id, received, total) {
                        (progress.downloads_changed)();
                    }
                    let finished = total > 0 && received >= total;
                    if let Some(limit) = progress.downloads.limit(game_limit(&progress)).filter(|_| !finished) {
                        let now = Instant::now();
                        let wait = THROTTLES.with(|m| {
                            m.borrow_mut()
                                .entry(id)
                                .or_insert_with(|| Throttle::new(now, received))
                                .pause_for(now, received, limit)
                        });
                        if let Some(wait) = wait {
                            operation.Pause()?;
                            (progress.resume_later)(id, wait);
                        }
                    }
                    Ok(())
                })),
                &mut token,
            );
            if progress_hook.is_err() {
                return failed_start();
            }

            let state = hooks.clone();
            let state_hook = operation.add_StateChanged(
                &StateChangedEventHandler::create(Box::new(move |operation, _| {
                    let Some(operation) = operation else { return Ok(()) };
                    let mut now = COREWEBVIEW2_DOWNLOAD_STATE::default();
                    operation.State(&mut now)?;
                    let mut why = None;
                    let end = match now {
                        COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED => {
                            // A small file is complete before the engine reports any progress.
                            if let Ok((received, total)) = counted(&operation) {
                                state.downloads.progress(id, received, total);
                            }
                            DownloadState::Ready
                        }
                        COREWEBVIEW2_DOWNLOAD_STATE_IN_PROGRESS => {
                            if state.downloads.resume(id) {
                                (state.downloads_changed)();
                            }
                            return Ok(());
                        }
                        COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => {
                            // Our own throttle pausing is not a failure.
                            let mut reason = COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON::default();
                            operation.InterruptReason(&mut reason)?;
                            if reason == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_PAUSED {
                                return Ok(());
                            }
                            let mut resumable = Default::default();
                            operation.CanResume(&mut resumable)?;
                            // A long pause outlives its connection; it can still go on later.
                            if resumable.as_bool() && (state.downloads.interrupt(id) || state.downloads.is_paused(id)) {
                                THROTTLES.with(|m| m.borrow_mut().remove(&id));
                                (state.downloads_changed)();
                                return Ok(());
                            }
                            why = reason_of(reason);
                            DownloadState::Failed
                        }
                        _ => return Ok(()),
                    };
                    THROTTLES.with(|m| m.borrow_mut().remove(&id));
                    OPERATIONS.with(|m| m.borrow_mut().remove(&id));
                    RETIRED.with(|r| r.borrow_mut().retain(|(of, _)| *of != id));
                    if if end == DownloadState::Failed { state.downloads.fail(id, why) } else { state.downloads.finish(id, end) } {
                        (state.downloads_changed)();
                    }
                    Ok(())
                })),
                &mut token,
            );
            if state_hook.is_err() {
                return failed_start();
            }

            // Releasing the object of a download the engine picked up again silences
            // the one that replaces it, so the old one is held until the end.
            if let Some(old) = OPERATIONS.with(|m| m.borrow_mut().insert(id, operation)) {
                RETIRED.with(|r| r.borrow_mut().push((id, old)));
            }
            (hooks.downloads_changed)();

            keep_document(webview, &hooks)
        })),
        &mut token,
    )
}
