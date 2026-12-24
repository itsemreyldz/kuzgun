use super::*;
use crate::site_control::Want;

fn trusted(raw: &str, dev: bool) -> bool {
    tauri::Url::parse(raw).is_ok_and(|url| crate::navigation_allowed(&url, dev))
}

fn frame_allowed(raw: &str) -> bool {
    tauri::Url::parse(raw).is_ok_and(|url| match url.scheme() {
        "http" | "https" => !panes::is_app_origin(&url, tauri::is_dev()),
        "about" => matches!(url.path(), "blank" | "srcdoc"),
        "data" | "blob" => true,
        _ => false,
    })
}

/// What a page may be given at all; everything else stays refused without a word.
fn wanted(kind: COREWEBVIEW2_PERMISSION_KIND) -> Option<Want> {
    Some(match kind {
        COREWEBVIEW2_PERMISSION_KIND_CAMERA => Want::Camera,
        COREWEBVIEW2_PERMISSION_KIND_MICROPHONE => Want::Microphone,
        COREWEBVIEW2_PERMISSION_KIND_GEOLOCATION => Want::Location,
        COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ => Want::Clipboard,
        _ => return None,
    })
}

pub fn permissions(core: &ICoreWebView2, main: bool, page: Option<std::rc::Rc<Hooks>>) -> windows_core::Result<()> {
    let mut token = 0;
    // SAFETY: registration and callbacks stay on the controller's STA.
    unsafe {
        core.add_FrameNavigationStarting(
            &webview2_com::NavigationStartingEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    if main || !wide_string(|p| args.Uri(p)).is_ok_and(|uri| frame_allowed(&uri)) {
                        args.SetCancel(true)?;
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
        core.cast::<ICoreWebView2_18>()?.add_LaunchingExternalUriScheme(
            &webview2_com::LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| {
                if let Some(args) = args {
                    args.SetCancel(true)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        core.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(move |sender, args| {
                let Some(args) = args else { return Ok(()) };
                args.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)?;
                args.cast::<ICoreWebView2PermissionRequestedEventArgs3>()?.SetSavesInProfile(false)?;
                let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                args.PermissionKind(&mut kind)?;
                if let Some(page) = &page {
                    let asking = wide_string(|p| args.Uri(p))?;
                    if wanted(kind).is_some_and(|what| (page.permit)(what, &asking)) {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                    }
                    return Ok(());
                }
                let Some(sender) = sender.filter(|_| main) else { return Ok(()) };
                let mut user = BOOL::default();
                args.IsUserInitiated(&mut user)?;
                if crate::window::take_media_intent(kind == COREWEBVIEW2_PERMISSION_KIND_CAMERA)
                    && user.as_bool()
                    && matches!(kind, COREWEBVIEW2_PERMISSION_KIND_CAMERA | COREWEBVIEW2_PERMISSION_KIND_MICROPHONE)
                    && trusted(&wide_string(|p| sender.Source(p))?, tauri::is_dev())
                    && trusted(&wide_string(|p| args.Uri(p))?, tauri::is_dev())
                {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                }
                Ok(())
            })),
            &mut token,
        )
    }
}

/// Whether KUZGUN's own window was asked to show a document that is not its own. This event also
/// fires for what the shell's other filters match, such as the `ipc.localhost` calls: stopping those
/// would push every command onto the message fallback, which cannot carry raw bytes.
fn foreign_document(context: COREWEBVIEW2_WEB_RESOURCE_CONTEXT, uri: &str, dev: bool) -> bool {
    context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT && !trusted(uri, dev)
}

fn shell_documents(core: &ICoreWebView2, env: ICoreWebView2Environment) -> windows_core::Result<()> {
    // NavigationStarting may race a network request. Intercept document traffic too.
    let mut token = 0;
    // SAFETY: both objects belong to this webview's UI thread.
    unsafe {
        core.AddWebResourceRequestedFilter(&HSTRING::from("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT)?;
        core.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT;
                if args.ResourceContext(&mut context).is_err() {
                    context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT;
                }
                let uri = wide_string(|p| args.Request()?.Uri(p)).unwrap_or_default();
                if foreign_document(context, &uri, tauri::is_dev()) {
                    let response = env.CreateWebResourceResponse(
                        None::<&IStream>, 403, &HSTRING::from("Blocked"), &HSTRING::new(),
                    )?;
                    args.SetResponse(&response)?;
                }
                Ok(())
            })),
            &mut token,
        )
    }
}

pub fn secure_window(platform: &PlatformWebview, main: bool) {
    // SAFETY: called from with_webview on the controller thread.
    unsafe {
        let controller = platform.controller();
        if controller.CoreWebView2().and_then(|core| {
            shell_documents(&core, platform.environment())?;
            permissions(&core, main, None)
        }).is_err() {
            let _ = controller.Close();
        }
    }
}

#[cfg(test)]
mod tests;
