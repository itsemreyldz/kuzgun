//! WebView2 hooks for page panes (Windows). Everything here runs on the main
//! thread, which owns the COM objects.
//!
//! * every sub-resource request goes through the shield
//! * browser shortcuts work while a website has the keyboard
//! * popups need a user gesture and open as tabs
//! * downloads go to the zero-trace session cache
//! * focus, load and network-error notifications for the UI
//! * hardware profile, forced dark mode, page pictures and the game-mode throttle

use crate::{
    downloads::{DownloadState, Downloads},
    extensions::{EngineSet, Synced},
    gamer::{Pulse, Throttle, DOWNLOAD_LIMIT},
    panes::{self, PaneEvent},
    shortcuts::{self, Shortcut},
};
use core_vault::{
    identity::HardwareProfile,
    page_scripts,
    shield::{Category, Request, ResourceType},
    Shield,
};
use std::{
    cell::Cell,
    cell::RefCell,
    collections::HashMap,
    sync::{mpsc::Sender, Arc},
    time::{Duration, Instant},
};
use tauri::webview::PlatformWebview;
use webview2_com::{
    take_pwstr, AcceleratorKeyPressedEventHandler, AddScriptToExecuteOnDocumentCreatedCompletedHandler,
    BrowserExtensionEnableCompletedHandler, BrowserExtensionRemoveCompletedHandler, BytesReceivedChangedEventHandler,
    CallDevToolsProtocolMethodCompletedHandler, CapturePreviewCompletedHandler, ClearBrowsingDataCompletedHandler,
    DevToolsProtocolEventReceivedEventHandler,
    ContainsFullScreenElementChangedEventHandler, ContextMenuRequestedEventHandler, CustomItemSelectedEventHandler, PrintToPdfCompletedHandler,
    ProfileAddBrowserExtensionCompletedHandler, ProfileGetBrowserExtensionsCompletedHandler,
    DownloadStartingEventHandler, ExecuteScriptCompletedHandler, FocusChangedEventHandler, PermissionRequestedEventHandler,
    IsDocumentPlayingAudioChangedEventHandler, IsMutedChangedEventHandler,
    Microsoft::Web::WebView2::Win32::*, NavigationCompletedEventHandler, NewWindowRequestedEventHandler,
    ProcessFailedEventHandler, StateChangedEventHandler, WebResourceRequestedEventHandler, GetProcessExtendedInfosCompletedHandler,
    TrySuspendCompletedHandler, GetFaviconCompletedHandler,
};
use windows::Win32::{
    System::Com::{IStream, STREAM_SEEK_SET},
    UI::Shell::SHCreateMemStream,
};
use windows_core::{Interface, BOOL, HSTRING, PWSTR};

mod addons;
pub use addons::{Report, sync_extensions};
mod transfers;
use transfers::*;
pub use transfers::{pause_download, release_download};
mod everyday;
pub use everyday::{find, forget_sizes, print, zoom, Zoom};
mod certificate;
pub use certificate::{certificate, Certificate};
mod pageops;
use pageops::*;
pub use pageops::{reload, title, empty, on_devtools_event, print_pdf, try_suspend, page_process, process_memory, set_muted, evaluate, devtools, set_force_dark, capture_png, set_memory_low, is_playing_audio, favicon, list_processes, prefer_light, process_time};

#[link(name = "user32")]
extern "system" {
    fn GetKeyState(virtual_key: i32) -> i16;
    fn GetAsyncKeyState(virtual_key: i32) -> i16;
}

pub type Permit = Box<dyn Fn(crate::site_control::Want, &str) -> bool + Send>;

/// What the hooks of one pane need from the shell.
pub struct Hooks {
    pub id: String,
    pub shield: Arc<Shield>,
    pub downloads: Arc<Downloads>,
    /// The page leaves nothing behind, and neither do its unfinished downloads.
    pub ephemeral: bool,
    pub download_begun: Box<dyn Fn(u64) + Send>,
    /// Hardware profile this page presents.
    pub identity: Option<HardwareProfile>,
    /// The tab had forced dark mode on.
    pub force_dark: bool,
    /// The tab was muted before it reloaded.
    pub muted: bool,
    pub pulse: Arc<Pulse>,
    /// Resume a throttled download after a wait.
    pub resume_later: Box<dyn Fn(u64, Duration) + Send>,
    /// The URL of the page the pane currently shows.
    pub top_url: Box<dyn Fn() -> String + Send>,
    /// Whether the page may have what the site at this address asks for.
    pub permit: Permit,
    /// Whether going to this address was just refused in this pane.
    pub refused: Box<dyn Fn(&str) -> bool + Send>,
    pub emit: Box<dyn Fn(PaneEvent) + Send>,
    /// A navigation turned out not to replace the document (it became a download).
    pub document_kept: Box<dyn Fn(String) -> u32 + Send>,
    /// The last navigation ended without a new page.
    pub stayed: Box<dyn Fn() + Send>,
    /// Whether a window asked for at this address is a message of the page to the shell; if so it was heard.
    pub message: Box<dyn Fn(&str) -> bool + Send>,
    /// The shield logged something new.
    pub shield_changed: Box<dyn Fn() + Send>,
    pub downloads_changed: Box<dyn Fn() + Send>,
}

thread_local! {
    /// Running downloads, kept so they can be cancelled (main thread only).
    static OPERATIONS: RefCell<HashMap<u64, ICoreWebView2DownloadOperation>> = RefCell::new(HashMap::new());
    /// Replaced download objects, held until their download ends.
    static RETIRED: RefCell<Vec<(u64, ICoreWebView2DownloadOperation)>> = const { RefCell::new(Vec::new()) };
    /// Rate limiters of the downloads running while game mode is on.
    static THROTTLES: RefCell<HashMap<u64, Throttle>> = RefCell::new(HashMap::new());
    /// Pane id → the document-start script keeping it dark.
    static DARK_SCRIPTS: RefCell<HashMap<String, String>> = RefCell::new(HashMap::new());
}

/// Bring a download on again after the throttle's wait; one that was paused stays so.
pub fn resume_download(id: u64) {
    if PAUSED.with(|p| p.borrow().contains(&id)) {
        return;
    }
    if let Some(op) = OPERATIONS.with(|m| m.borrow().get(&id).cloned()) {
        // SAFETY: the COM object belongs to this (main) thread.
        let _ = unsafe { op.Resume() };
    }
}

/// Game mode ended: nothing stays paused.
pub fn resume_all_downloads() {
    THROTTLES.with(|m| m.borrow_mut().clear());
    let all: Vec<u64> = OPERATIONS.with(|m| m.borrow().keys().copied().collect());
    all.into_iter().for_each(resume_download);
}

/// The speed limit changed: averages are counted anew from here.
pub fn reset_throttles() {
    THROTTLES.with(|m| m.borrow_mut().clear());
}

pub fn cancel_download(id: u64) {
    PAUSED.with(|p| p.borrow_mut().remove(&id));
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
pub fn attach_and_load(
    platform: &PlatformWebview,
    hooks: Hooks,
    url: &str,
    extensions: Option<(EngineSet, Report)>,
) -> windows_core::Result<()> {
    let controller = platform.controller();
    let environment = platform.environment();
    let environment_version = environment.clone();
    // SAFETY: called by `with_webview` on the thread that owns these objects.
    unsafe {
        let core = controller.CoreWebView2()?;
        let hooks = std::rc::Rc::new(hooks);
        crate::identity::follow(&core);
        block_requests(&core, environment, &hooks)?;
        keyboard_and_focus(&controller, &core, &hooks)?;
        permissions(&core, false, Some(hooks.clone()))?;
        popups(&core, &hooks)?;
        downloads(&core, &hooks)?;
        load_state(&core, &hooks)?;
        sound(&core, &hooks)?;
        fullscreen(&core, &hooks)?;
        everyday::zooming(&controller, &core, &hooks)?;
        process_failed(&core, &hooks)?;
        page_menu(&core, &environment_version, &hooks)?;
        if let Some(profile) = &hooks.identity {
            let version = wide_string(|p| environment_version.BrowserVersionString(p))?;
            if let Some(params) = profile.user_agent_override(&version) {
                core.CallDevToolsProtocolMethod(
                    &HSTRING::from("Emulation.setUserAgentOverride"),
                    &HSTRING::from(params),
                    &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(()))),
                )?;
            }
        }
        if hooks.force_dark {
            keep_dark(&core, &hooks.id)?;
        }
        let target = HSTRING::from(url);
        match extensions {
            // Content scripts must be in place before the page loads.
            Some((set, report)) => {
                let next = core.clone();
                sync_extensions(&core, set, move |synced| {
                    report(synced);
                    let _ = next.Navigate(&target);
                });
                Ok(())
            }
            None => core.Navigate(&target),
        }
    }
}

/// Clear cookies, storage and caches of this webview's profile; `done` runs after.
pub fn clear_profile(platform: &PlatformWebview, done: impl FnOnce() + 'static) {
    let done = std::rc::Rc::new(RefCell::new(Some(done)));
    let finished = done.clone();
    let run = move || {
        if let Some(done) = finished.borrow_mut().take() {
            done();
        }
    };
    let fallback = run.clone();
    let handler = ClearBrowsingDataCompletedHandler::create(Box::new(move |_| {
        run();
        Ok(())
    }));
    // SAFETY: called by `with_webview` on the owning thread.
    let started = unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_13>()?.Profile()?.cast::<ICoreWebView2Profile2>()?.ClearBrowsingDataAll(&handler))
    };
    if started.is_err() {
        fallback();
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
        let internal = tauri::Url::parse(&url).is_ok_and(|u| panes::is_app_origin(&u, tauri::is_dev()));
        // Refusing a navigation the page itself started does not stop its request: the engine has already sent it on.
        let held = context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT && (hooks.refused)(&url);
        let stopped = internal || held || hooks.shield.check(&Request { url: &url, source_url, resource_type }).is_blocked();
        crate::wall::note(&hooks.id, &top, &url, stopped);
        if stopped {
            let empty = HSTRING::new();
            let response =
                env.CreateWebResourceResponse(None::<&IStream>, 403, &HSTRING::from("Blocked"), &empty)?;
            args.SetResponse(&response)?;
            (hooks.shield_changed)();
        } else if crate::media::note(&hooks.id, &top, &url, context == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA) {
            (hooks.emit)(PaneEvent::Media { id: hooks.id.clone(), url: top.clone() });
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
        &AcceleratorKeyPressedEventHandler::create(Box::new(move |controller, args| {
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
            match shortcuts::pressed(key, held(0x11), held(0x10), held(0x12)) {
                shortcuts::Pressed::Run(shortcut) => {
                    args.SetHandled(true)?;
                    match shortcut {
                        Shortcut::Reload => page.Reload()?,
                        Shortcut::Ghost => (keys.emit)(PaneEvent::Ghost),
                        action => (keys.emit)(PaneEvent::Shortcut { id: keys.id.clone(), action }),
                    }
                }
                shortcuts::Pressed::Swallow => args.SetHandled(true)?,
                // A preview above the page closes; whatever the page does with the key happens too.
                shortcuts::Pressed::Pass if key == 0x1B && keys.id.starts_with(panes::PREVIEW) => (keys.emit)(PaneEvent::Escape { id: keys.id.clone() }),
                shortcuts::Pressed::Pass => {
                    if let (Some(zoom), Some(controller)) = (everyday::zoom_key(key, held(0x11), held(0x10), held(0x12)), controller) {
                        args.SetHandled(true)?;
                        everyday::zoom_by_key(&controller, &keys, zoom)?;
                    }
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
            if (hooks.message)(&url) {
                return Ok(());
            }
            let top = (hooks.top_url)();
            // VK_CONTROL and VK_SHIFT as they are now: the page, not this window, has the keyboard.
            let held = |vk: i32| GetAsyncKeyState(vk) < 0;
            let middle = panes::take_middle(&hooks.id);
            let behind = middle || (user.as_bool() && held(0x11) && !held(0x10));
            match panes::popup_decision(&url, &top, user.as_bool() || middle, cfg!(debug_assertions), &hooks.shield) {
                panes::Popup::OpenTab(url) => (hooks.emit)(PaneEvent::OpenTab { id: hooks.id.clone(), url, behind }),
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

/// A download is not a page change: keep the shell and the address bar on the document.
unsafe fn keep_document(webview: Option<ICoreWebView2>, hooks: &Shared) -> windows_core::Result<()> {
    let Some(webview) = webview else { return Ok(()) };
    let document = wide_string(|p| webview.Source(p))?;
    if panes::is_page_url(&document) {
        let mark = (hooks.document_kept)(document.clone());
        (hooks.emit)(PaneEvent::Kept { id: hooks.id.clone(), url: document, mark });
        let title = wide_string(|p| webview.DocumentTitle(p))?;
        (hooks.emit)(PaneEvent::Title { id: hooks.id.clone(), title });
    }
    Ok(())
}

/// Tell the UI when this page starts or stops making sound (nothing polls).
unsafe fn sound(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let core8: ICoreWebView2_8 = core.cast()?;
    core8.SetIsMuted(hooks.muted)?;
    let report = {
        let (core8, hooks) = (core8.clone(), hooks.clone());
        move || -> windows_core::Result<()> {
            let (mut playing, mut muted) = (BOOL::default(), BOOL::default());
            core8.IsDocumentPlayingAudio(&mut playing)?;
            core8.IsMuted(&mut muted)?;
            (hooks.emit)(PaneEvent::Audio { id: hooks.id.clone(), playing: playing.as_bool(), muted: muted.as_bool() });
            Ok(())
        }
    };
    let mut token = 0i64;
    let on_playing = report.clone();
    core8.add_IsDocumentPlayingAudioChanged(
        &IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |_, _| on_playing())),
        &mut token,
    )?;
    core8.add_IsMutedChanged(&IsMutedChangedEventHandler::create(Box::new(move |_, _| report())), &mut token)
}

/// Tell the UI when an element of this page goes full screen or leaves it (nothing polls).
/// The page is a child view: the window has to give it the whole area, and the UI does that.
unsafe fn fullscreen(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let hooks = hooks.clone();
    let mut token = 0i64;
    core.add_ContainsFullScreenElementChanged(
        &ContainsFullScreenElementChangedEventHandler::create(Box::new(move |sender, _| {
            let Some(sender) = sender else { return Ok(()) };
            let mut on = BOOL::default();
            sender.ContainsFullScreenElement(&mut on)?;
            (hooks.emit)(PaneEvent::Fullscreen { id: hooks.id.clone(), on: on.as_bool() });
            Ok(())
        })),
        &mut token,
    )
}

/// What a failed engine process means for the page: `Some(frozen)` when this page is lost.
/// A sub-frame's renderer, the graphics process and helpers are restarted by the engine itself;
/// a lost browser process takes all its pages: with the interface among them KUZGUN starts anew (`interface_lost`),
/// else it was the engine of one account or tunnel, and its tabs need new webviews (`gone`).
fn lost_page(kind: COREWEBVIEW2_PROCESS_FAILED_KIND) -> Option<bool> {
    match kind {
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => Some(false),
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => Some(true),
        _ => None,
    }
}

/// The part of the engine that failed, as the notes in System Status name it.
fn failed_part(kind: COREWEBVIEW2_PROCESS_FAILED_KIND) -> &'static str {
    match kind {
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => "engine",
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => "page",
        COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED => "frame",
        COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED => "gpu",
        _ => "helper",
    }
}

/// The same for KUZGUN's own screen: a frozen interface is not a frozen page.
fn failed_part_of_interface(kind: COREWEBVIEW2_PROCESS_FAILED_KIND) -> &'static str {
    match failed_part(kind) {
        "page" => "interface",
        part => part,
    }
}

/// The engine's own reason and exit code; never an address.
unsafe fn how_it_failed(args: &ICoreWebView2ProcessFailedEventArgs) -> String {
    let Ok(more) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() else { return "unknown".into() };
    let (mut reason, mut code) = (COREWEBVIEW2_PROCESS_FAILED_REASON::default(), 0);
    if more.Reason(&mut reason).is_err() || more.ExitCode(&mut code).is_err() {
        return "unknown".into();
    }
    let why = match reason {
        COREWEBVIEW2_PROCESS_FAILED_REASON_UNRESPONSIVE => "frozen",
        COREWEBVIEW2_PROCESS_FAILED_REASON_TERMINATED => "ended",
        COREWEBVIEW2_PROCESS_FAILED_REASON_CRASHED => "crashed",
        COREWEBVIEW2_PROCESS_FAILED_REASON_LAUNCH_FAILED => "not started",
        COREWEBVIEW2_PROCESS_FAILED_REASON_OUT_OF_MEMORY => "out of memory",
        _ => "stopped",
    };
    format!("{why} {code:#x}")
}

unsafe fn note_failure(args: &ICoreWebView2ProcessFailedEventArgs, kind: COREWEBVIEW2_PROCESS_FAILED_KIND, part: &str) {
    let how = how_it_failed(args);
    if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE {
        crate::health::note_freeze(part, &how);
    } else {
        crate::health::note(part, &how);
    }
}

/// Tell the UI when this page's process ends or stops answering, so only this tab shows it.
unsafe fn process_failed(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let hooks = hooks.clone();
    let mut token = 0i64;
    core.add_ProcessFailed(
        &ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            args.ProcessFailedKind(&mut kind)?;
            note_failure(&args, kind, failed_part(kind));
            let gone = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
            if let Some(frozen) = lost_page(kind).or(gone.then_some(false)) {
                (hooks.emit)(PaneEvent::Crashed { id: hooks.id.clone(), frozen, gone });
            }
            Ok(())
        })),
        &mut token,
    )
}

/// Tell `lost` when KUZGUN's own screen loses its process: `true` when the whole engine is gone.
pub fn watch_interface(platform: &PlatformWebview, lost: impl Fn(bool) + 'static) {
    let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
        // SAFETY: the engine passes live arguments to its own handler.
        unsafe { args.ProcessFailedKind(&mut kind)? };
        unsafe { note_failure(&args, kind, failed_part_of_interface(kind)) };
        if let Some(engine_gone) = lost_interface(kind) {
            lost(engine_gone);
        }
        Ok(())
    }));
    let mut token = 0i64;
    // SAFETY: called from `with_webview` on the controller thread.
    let _ = unsafe { platform.controller().CoreWebView2().and_then(|core| core.add_ProcessFailed(&handler, &mut token)) };
}

/// Whether the interface is gone, and if so whether the engine went with it.
fn lost_interface(kind: COREWEBVIEW2_PROCESS_FAILED_KIND) -> Option<bool> {
    match kind {
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => Some(true),
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => Some(false),
        _ => None,
    }
}

mod menu;
use menu::page_menu;
mod permissions;
pub use permissions::{permissions, secure_window};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_loss_of_a_page_shows_a_notice() {
        assert_eq!(lost_page(COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED), Some(false));
        assert_eq!(lost_page(COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE), Some(true));
        // The engine restarts these on its own; a tab must not claim to be lost.
        assert_eq!(lost_page(COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED), None);
        assert_eq!(lost_page(COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED), None);
        assert_eq!(lost_page(COREWEBVIEW2_PROCESS_FAILED_KIND_UTILITY_PROCESS_EXITED), None);
        // The interface answers for itself: a dead screen or a dead engine, nothing less.
        assert_eq!(lost_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED), Some(true));
        assert_eq!(lost_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED), Some(false));
        assert_eq!(lost_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE), None);
        assert_eq!(lost_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED), None);
    }

    #[test]
    fn a_frozen_interface_is_not_noted_as_a_frozen_page() {
        assert_eq!(failed_part_of_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE), "interface");
        assert_eq!(failed_part_of_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED), "interface");
        assert_eq!(failed_part_of_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED), "engine");
        assert_eq!(failed_part_of_interface(COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED), "gpu");
        assert_eq!(failed_part(COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE), "page");
    }
}
