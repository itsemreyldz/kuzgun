//! WebView2 hooks for page panes (Windows). Everything here runs on the main
//! thread, which owns the COM objects.
//!
//! * every sub-resource request goes through the shield
//! * browser shortcuts work while a website has the keyboard
//! * popups need a user gesture and open as tabs
//! * downloads go to the zero-trace session cache
//! * focus, load and network-error notifications for the UI

use crate::{
    downloads::{DownloadState, Downloads},
    panes::{self, PaneEvent},
    shortcuts::{self, Shortcut},
};
use core_vault::{
    shield::{Category, Request, ResourceType},
    Shield,
};
use std::{cell::Cell, cell::RefCell, collections::HashMap, sync::Arc};
use tauri::webview::PlatformWebview;
use webview2_com::{
    take_pwstr, AcceleratorKeyPressedEventHandler, BytesReceivedChangedEventHandler,
    CallDevToolsProtocolMethodCompletedHandler, DownloadStartingEventHandler, FocusChangedEventHandler,
    Microsoft::Web::WebView2::Win32::*, NavigationCompletedEventHandler, NewWindowRequestedEventHandler,
    StateChangedEventHandler, WebResourceRequestedEventHandler,
};
use windows::Win32::System::Com::IStream;
use windows_core::{Interface, BOOL, HSTRING, PWSTR};

#[link(name = "user32")]
extern "system" {
    fn GetKeyState(virtual_key: i32) -> i16;
}

/// What the hooks of one pane need from the shell.
pub struct Hooks {
    pub id: String,
    pub shield: Arc<Shield>,
    pub downloads: Arc<Downloads>,
    /// The URL of the page the pane currently shows.
    pub top_url: Box<dyn Fn() -> String + Send>,
    pub emit: Box<dyn Fn(PaneEvent) + Send>,
    /// A navigation turned out not to replace the document (it became a download).
    pub document_kept: Box<dyn Fn(String) + Send>,
    /// The shield logged something new.
    pub shield_changed: Box<dyn Fn() + Send>,
    pub downloads_changed: Box<dyn Fn() + Send>,
}

thread_local! {
    /// Running downloads, kept so they can be cancelled (main thread only).
    static OPERATIONS: RefCell<HashMap<u64, ICoreWebView2DownloadOperation>> = RefCell::new(HashMap::new());
}

pub fn cancel_download(id: u64) {
    if let Some(op) = OPERATIONS.with(|m| m.borrow_mut().remove(&id)) {
        // SAFETY: the COM object belongs to this (main) thread.
        let _ = unsafe { op.Cancel() };
    }
}

pub fn cancel_all_downloads() {
    let all: Vec<_> = OPERATIONS.with(|m| m.borrow_mut().drain().collect());
    for (_, op) in all {
        // SAFETY: as above.
        let _ = unsafe { op.Cancel() };
    }
}

fn wide_string(read: impl FnOnce(*mut PWSTR) -> windows_core::Result<()>) -> windows_core::Result<String> {
    let mut out = PWSTR::null();
    read(&mut out)?;
    Ok(take_pwstr(out))
}

/// `None` for the top-level document, which the navigation gate already judged.
fn resource_type(context: COREWEBVIEW2_WEB_RESOURCE_CONTEXT, url: &str, top: &str) -> Option<ResourceType> {
    Some(match context {
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT if url == top => return None,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT => ResourceType::Subdocument,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT => ResourceType::Script,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_IMAGE => ResourceType::Image,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_STYLESHEET => ResourceType::Stylesheet,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FONT => ResourceType::Font,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA => ResourceType::Media,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST | COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH => ResourceType::Xhr,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_WEBSOCKET => ResourceType::Websocket,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_PING => ResourceType::Ping,
        _ => ResourceType::Other,
    })
}

/// Network failures worth replacing with our own error screen. "Aborted" and
/// "cancelled" are excluded: downloads and blocked navigations report those.
fn load_error_code(status: COREWEBVIEW2_WEB_ERROR_STATUS) -> Option<&'static str> {
    Some(match status {
        COREWEBVIEW2_WEB_ERROR_STATUS_HOST_NAME_NOT_RESOLVED => "dns",
        COREWEBVIEW2_WEB_ERROR_STATUS_CANNOT_CONNECT
        | COREWEBVIEW2_WEB_ERROR_STATUS_SERVER_UNREACHABLE
        | COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_RESET => "connect",
        COREWEBVIEW2_WEB_ERROR_STATUS_TIMEOUT => "timeout",
        COREWEBVIEW2_WEB_ERROR_STATUS_DISCONNECTED => "offline",
        COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_COMMON_NAME_IS_INCORRECT
        | COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_EXPIRED
        | COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_IS_INVALID
        | COREWEBVIEW2_WEB_ERROR_STATUS_CERTIFICATE_REVOKED
        | COREWEBVIEW2_WEB_ERROR_STATUS_CLIENT_CERTIFICATE_CONTAINS_ERRORS => "certificate",
        _ => return None,
    })
}

/// Install every hook on a freshly created pane and then load `url`.
pub fn attach_and_load(platform: &PlatformWebview, hooks: Hooks, url: &str) -> windows_core::Result<()> {
    let controller = platform.controller();
    let environment = platform.environment();
    // SAFETY: called by `with_webview` on the thread that owns these objects.
    unsafe {
        let core = controller.CoreWebView2()?;
        let hooks = std::rc::Rc::new(hooks);
        block_requests(&core, environment, &hooks)?;
        keyboard_and_focus(&controller, &core, &hooks)?;
        popups(&core, &hooks)?;
        downloads(&core, &hooks)?;
        load_state(&core, &hooks)?;
        core.Navigate(&HSTRING::from(url))
    }
}

type Shared = std::rc::Rc<Hooks>;

unsafe fn block_requests(core: &ICoreWebView2, env: ICoreWebView2Environment, hooks: &Shared) -> windows_core::Result<()> {
    let everything = HSTRING::from("*");
    match core.cast::<ICoreWebView2_22>() {
        // Includes service and shared workers.
        Ok(core22) => core22.AddWebResourceRequestedFilterWithRequestSourceKinds(
            &everything,
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
        )?,
        Err(_) => core.AddWebResourceRequestedFilter(&everything, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?,
    }
    let hooks = hooks.clone();
    let handler = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let request = args.Request()?;
        let url = wide_string(|p| request.Uri(p))?;
        let mut context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT::default();
        args.ResourceContext(&mut context)?;
        let top = (hooks.top_url)();
        let Some(resource_type) = resource_type(context, &url, &top) else { return Ok(()) };
        let source_url = (!top.is_empty()).then_some(top.as_str());
        if hooks.shield.check(&Request { url: &url, source_url, resource_type }).is_blocked() {
            let empty = HSTRING::new();
            let response =
                env.CreateWebResourceResponse(None::<&IStream>, 403, &HSTRING::from("Blocked"), &empty)?;
            args.SetResponse(&response)?;
            (hooks.shield_changed)();
        }
        Ok(())
    }));
    let mut token = 0i64;
    core.add_WebResourceRequested(&handler, &mut token)
}

unsafe fn keyboard_and_focus(
    controller: &ICoreWebView2Controller,
    core: &ICoreWebView2,
    hooks: &Shared,
) -> windows_core::Result<()> {
    let mut token = 0i64;
    let keys = hooks.clone();
    let page = core.clone();
    controller.add_AcceleratorKeyPressed(
        &AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
            args.KeyEventKind(&mut kind)?;
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN {
                return Ok(());
            }
            let mut key = 0u32;
            args.VirtualKey(&mut key)?;
            // VK_CONTROL, VK_SHIFT, VK_MENU
            let held = |vk: i32| GetKeyState(vk) < 0;
            if let Some(shortcut) = shortcuts::from_key(key, held(0x11), held(0x10), held(0x12)) {
                args.SetHandled(true)?;
                match shortcut {
                    Shortcut::Reload => page.Reload()?,
                    Shortcut::Ghost => (keys.emit)(PaneEvent::Ghost),
                    action => (keys.emit)(PaneEvent::Shortcut { id: keys.id.clone(), action }),
                }
            }
            Ok(())
        })),
        &mut token,
    )?;

    let focus = hooks.clone();
    controller.add_GotFocus(
        &FocusChangedEventHandler::create(Box::new(move |_, _| {
            (focus.emit)(PaneEvent::Focus { id: focus.id.clone() });
            Ok(())
        })),
        &mut token,
    )
}

unsafe fn popups(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let hooks = hooks.clone();
    let mut token = 0i64;
    core.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            args.SetHandled(true)?;
            let mut user = BOOL::default();
            args.IsUserInitiated(&mut user)?;
            let url = wide_string(|p| args.Uri(p))?;
            let top = (hooks.top_url)();
            match panes::popup_decision(&url, &top, user.as_bool(), cfg!(debug_assertions), &hooks.shield) {
                panes::Popup::OpenTab(url) => (hooks.emit)(PaneEvent::OpenTab { id: hooks.id.clone(), url }),
                panes::Popup::Unsolicited => {
                    hooks.shield.report_external_block(Category::Ad, &url, Some(&top), "izinsiz açılır pencere");
                    (hooks.shield_changed)();
                }
                panes::Popup::Refused => (hooks.shield_changed)(),
            }
            Ok(())
        })),
        &mut token,
    )
}

unsafe fn downloads(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let core4: ICoreWebView2_4 = core.cast()?;
    let hooks = hooks.clone();
    let mut token = 0i64;
    core4.add_DownloadStarting(
        &DownloadStartingEventHandler::create(Box::new(move |webview, args| {
            let Some(args) = args else { return Ok(()) };
            args.SetHandled(true)?; // our UI replaces the built-in download flyout
            let operation = args.DownloadOperation()?;
            let suggested = wide_string(|p| args.ResultFilePath(p))?;
            let uri = wide_string(|p| operation.Uri(p))?;
            let mut total = 0i64;
            operation.TotalBytesToReceive(&mut total)?;
            let host = tauri::Url::parse(&uri).ok().and_then(|u| u.host_str().map(String::from)).unwrap_or_default();

            let Ok((id, path)) = hooks.downloads.begin(&hooks.id, &suggested, &host, total.max(0) as u64) else {
                return args.SetCancel(true);
            };
            args.SetResultFilePath(&HSTRING::from(path.as_os_str()))?;

            let mut token = 0i64;
            let progress = hooks.clone();
            operation.add_BytesReceivedChanged(
                &BytesReceivedChangedEventHandler::create(Box::new(move |operation, _| {
                    let Some(operation) = operation else { return Ok(()) };
                    let (mut received, mut total) = (0i64, 0i64);
                    operation.BytesReceived(&mut received)?;
                    operation.TotalBytesToReceive(&mut total)?;
                    if progress.downloads.progress(id, received.max(0) as u64, total.max(0) as u64) {
                        (progress.downloads_changed)();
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
                        COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => DownloadState::Failed,
                        _ => return Ok(()),
                    };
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

            // A download is not a page change: keep the shell and the address bar on the document.
            if let Some(webview) = webview {
                let document = wide_string(|p| webview.Source(p))?;
                if panes::is_page_url(&document) {
                    (hooks.document_kept)(document.clone());
                    (hooks.emit)(PaneEvent::Location { id: hooks.id.clone(), url: document });
                    let title = wide_string(|p| webview.DocumentTitle(p))?;
                    (hooks.emit)(PaneEvent::Title { id: hooks.id.clone(), title });
                }
            }
            Ok(())
        })),
        &mut token,
    )
}

unsafe fn load_state(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let hooks = hooks.clone();
    let first = Cell::new(true);
    let mut token = 0i64;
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
