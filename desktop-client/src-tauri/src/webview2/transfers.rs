//! Downloads started by a page.

use super::*;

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
            let mut total = 0i64;
            operation.TotalBytesToReceive(&mut total)?;
            let host = tauri::Url::parse(&uri).ok().and_then(|u| u.host_str().map(String::from)).unwrap_or_default();

            let Ok((id, path)) = hooks.downloads.begin(&hooks.id, &suggested, &host, total.max(0) as u64) else {
                return args.SetCancel(true);
            };
            args.SetResultFilePath(&HSTRING::from(path.as_os_str()))?;
            // Count from the first byte: progress events are about half a second apart.
            if hooks.pulse.active() {
                THROTTLES.with(|m| m.borrow_mut().insert(id, Throttle::new(Instant::now(), 0)));
            }

            let mut token = 0i64;
            let progress = hooks.clone();
            operation.add_BytesReceivedChanged(
                &BytesReceivedChangedEventHandler::create(Box::new(move |operation, _| {
                    let Some(operation) = operation else { return Ok(()) };
                    let (mut received, mut total) = (0i64, 0i64);
                    operation.BytesReceived(&mut received)?;
                    operation.TotalBytesToReceive(&mut total)?;
                    let received = received.max(0) as u64;
                    if progress.downloads.progress(id, received, total.max(0) as u64) {
                        (progress.downloads_changed)();
                    }
                    let finished = total > 0 && received >= total as u64;
                    if progress.pulse.active() && !finished {
                        let now = Instant::now();
                        let wait = THROTTLES.with(|m| {
                            m.borrow_mut()
                                .entry(id)
                                .or_insert_with(|| Throttle::new(now, received))
                                .pause_for(now, received, DOWNLOAD_LIMIT)
                        });
                        if let Some(wait) = wait {
                            operation.Pause()?;
                            (progress.resume_later)(id, wait);
                        }
                    }
                    Ok(())
                })),
                &mut token,
            )?;

            let state = hooks.clone();
            operation.add_StateChanged(
                &StateChangedEventHandler::create(Box::new(move |operation, _| {
                    let Some(operation) = operation else { return Ok(()) };
                    let mut now = COREWEBVIEW2_DOWNLOAD_STATE::default();
                    operation.State(&mut now)?;
                    let end = match now {
                        COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED => DownloadState::Ready,
                        COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => {
                            // Our own throttle pausing is not a failure.
                            let mut reason = COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON::default();
                            operation.InterruptReason(&mut reason)?;
                            if reason == COREWEBVIEW2_DOWNLOAD_INTERRUPT_REASON_USER_PAUSED {
                                return Ok(());
                            }
                            DownloadState::Failed
                        }
                        _ => return Ok(()),
                    };
                    THROTTLES.with(|m| m.borrow_mut().remove(&id));
                    OPERATIONS.with(|m| m.borrow_mut().remove(&id));
                    if state.downloads.finish(id, end) {
                        (state.downloads_changed)();
                    }
                    Ok(())
                })),
                &mut token,
            )?;

            OPERATIONS.with(|m| m.borrow_mut().insert(id, operation));
            (hooks.downloads_changed)();

            keep_document(webview, &hooks)
        })),
        &mut token,
    )
}
