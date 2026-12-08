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
    ContextMenuRequestedEventHandler, CustomItemSelectedEventHandler, PrintToPdfCompletedHandler,
    ProfileAddBrowserExtensionCompletedHandler, ProfileGetBrowserExtensionsCompletedHandler,
    DownloadStartingEventHandler, ExecuteScriptCompletedHandler, FocusChangedEventHandler, PermissionRequestedEventHandler,
    IsDocumentPlayingAudioChangedEventHandler, IsMutedChangedEventHandler,
    Microsoft::Web::WebView2::Win32::*, NavigationCompletedEventHandler, NewWindowRequestedEventHandler,
    StateChangedEventHandler, WebResourceRequestedEventHandler, GetProcessExtendedInfosCompletedHandler,
    TrySuspendCompletedHandler,
};
use windows::Win32::{
    System::Com::{IStream, STREAM_SEEK_SET},
    UI::Shell::SHCreateMemStream,
};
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
    /// Rate limiters of the downloads running while game mode is on.
    static THROTTLES: RefCell<HashMap<u64, Throttle>> = RefCell::new(HashMap::new());
    /// Pane id → the document-start script keeping it dark.
    static DARK_SCRIPTS: RefCell<HashMap<String, String>> = RefCell::new(HashMap::new());
}

pub fn resume_download(id: u64) {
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
        block_requests(&core, environment, &hooks)?;
        keyboard_and_focus(&controller, &core, &hooks)?;
        popups(&core, &hooks)?;
        downloads(&core, &hooks)?;
        load_state(&core, &hooks)?;
        sound(&core, &hooks)?;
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

/// Runs once with what the engine did.
pub type Report = Box<dyn FnOnce(Synced)>;

/// Collects the results of the asynchronous extension calls (main thread only).
struct Pending {
    left: Cell<usize>,
    synced: RefCell<Synced>,
    done: RefCell<Option<Report>>,
}

impl Pending {
    fn finish(&self) {
        self.left.set(self.left.get().saturating_sub(1));
        if self.left.get() == 0 {
            if let Some(done) = self.done.borrow_mut().take() {
                done(self.synced.take());
            }
        }
    }
}

/// Add, enable, disable and remove so the profile holds exactly the user's
/// extensions. `done` always runs, once.
pub fn sync_extensions(core: &ICoreWebView2, set: EngineSet, done: impl FnOnce(Synced) + 'static) {
    let pending = std::rc::Rc::new(Pending {
        left: Cell::new(1),
        synced: RefCell::default(),
        done: RefCell::new(Some(Box::new(done))),
    });
    // SAFETY: called on the thread that owns `core`; the callbacks run there too.
    let started = unsafe { list_extensions(core, set, pending.clone()) };
    if started.is_err() {
        pending.finish();
    }
}

unsafe fn list_extensions(core: &ICoreWebView2, set: EngineSet, pending: std::rc::Rc<Pending>) -> windows_core::Result<()> {
    let profile: ICoreWebView2Profile7 = core.cast::<ICoreWebView2_13>()?.Profile()?.cast()?;
    let adding = profile.clone();
    let handler = ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |_, list| {
        let mut present = HashMap::new();
        if let Some(list) = list {
            let mut count = 0;
            list.Count(&mut count)?;
            for index in 0..count {
                let extension = list.GetValueAtIndex(index)?;
                present.insert(wide_string(|p| extension.Id(p))?, extension);
            }
        }
        for wanted in set.wanted {
            match wanted.engine_id.and_then(|id| present.get(&id).map(|e| (id, e))) {
                Some((engine_id, extension)) => {
                    let mut enabled = BOOL::default();
                    extension.IsEnabled(&mut enabled)?;
                    pending.synced.borrow_mut().loaded.push((wanted.id, engine_id));
                    if enabled.as_bool() != wanted.enabled {
                        pending.left.set(pending.left.get() + 1);
                        let next = pending.clone();
                        let handler = BrowserExtensionEnableCompletedHandler::create(Box::new(move |_| {
                            next.finish();
                            Ok(())
                        }));
                        if extension.Enable(wanted.enabled, &handler).is_err() {
                            pending.finish();
                        }
                    }
                }
                None if wanted.enabled => {
                    pending.left.set(pending.left.get() + 1);
                    let next = pending.clone();
                    let id = wanted.id;
                    let handler = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |_, extension| {
                        if let Some(extension) = extension {
                            let engine_id = wide_string(|p| extension.Id(p))?;
                            next.synced.borrow_mut().loaded.push((id.clone(), engine_id));
                        }
                        next.finish();
                        Ok(())
                    }));
                    if adding.AddBrowserExtension(&HSTRING::from(wanted.path.as_os_str()), &handler).is_err() {
                        pending.finish();
                    }
                }
                None => {}
            }
        }
        for id in set.retired {
            match present.get(&id) {
                Some(extension) => {
                    pending.left.set(pending.left.get() + 1);
                    let next = pending.clone();
                    let handler = BrowserExtensionRemoveCompletedHandler::create(Box::new(move |result| {
                        if result.is_ok() {
                            next.synced.borrow_mut().removed.push(id.clone());
                        }
                        next.finish();
                        Ok(())
                    }));
                    if extension.Remove(&handler).is_err() {
                        pending.finish();
                    }
                }
                None => pending.synced.borrow_mut().removed.push(id),
            }
        }
        pending.finish(); // the one this call itself held
        Ok(())
    }));
    profile.GetBrowserExtensions(&handler)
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
        if hooks.shield.check(&Request { url: &url, source_url, resource_type }).is_blocked() {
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

/// A download is not a page change: keep the shell and the address bar on the document.
unsafe fn keep_document(webview: Option<ICoreWebView2>, hooks: &Shared) -> windows_core::Result<()> {
    let Some(webview) = webview else { return Ok(()) };
    let document = wide_string(|p| webview.Source(p))?;
    if panes::is_page_url(&document) {
        (hooks.document_kept)(document.clone());
        (hooks.emit)(PaneEvent::Location { id: hooks.id.clone(), url: document });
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

/// KUZGUN's own window may use the microphone: it only records after a button
/// press (voice commands, voice notes). Web pages are not affected.
pub fn allow_own_microphone(platform: &PlatformWebview) {
    // SAFETY: called by `with_webview` on the owning thread.
    let _ = unsafe {
        platform.controller().CoreWebView2().and_then(|core| {
            let mut token = 0i64;
            core.add_PermissionRequested(
                &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                    let Some(args) = args else { return Ok(()) };
                    let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                    args.PermissionKind(&mut kind)?;
                    if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                    }
                    Ok(())
                })),
                &mut token,
            )
        })
    };
}

/// KUZGUN's own entries in a page's right-click menu: `(label, action)`.
const HIDE: (&str, &str) = ("Bu öğeyi kalıcı gizle", "hide");
const KEEP: (&str, &str) = ("Sepete ekle", "basket");

/// What was right-clicked, as something to keep: a link, a picture or the selection.
unsafe fn clicked(args: &ICoreWebView2ContextMenuRequestedEventArgs) -> windows_core::Result<String> {
    let target = args.ContextMenuTarget()?;
    let mut has = BOOL::default();
    target.HasLinkUri(&mut has)?;
    if has.as_bool() {
        return wide_string(|p| target.LinkUri(p));
    }
    target.HasSourceUri(&mut has)?;
    if has.as_bool() {
        return wide_string(|p| target.SourceUri(p));
    }
    target.HasSelection(&mut has)?;
    if has.as_bool() {
        return wide_string(|p| target.SelectionText(p));
    }
    Ok(String::new())
}

unsafe fn page_menu(core: &ICoreWebView2, environment: &ICoreWebView2Environment, hooks: &Shared) -> windows_core::Result<()> {
    let core11: ICoreWebView2_11 = core.cast()?;
    let environment: ICoreWebView2Environment9 = environment.cast()?;
    let hooks = hooks.clone();
    let mut token = 0i64;
    core11.add_ContextMenuRequested(
        &ContextMenuRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let items = args.MenuItems()?;
            let mut count = 0u32;
            items.Count(&mut count)?;
            let value: String = clicked(&args)?.chars().take(20_000).collect();
            let entries: Vec<(&'static str, &str)> = if value.is_empty() { vec![HIDE] } else { vec![HIDE, KEEP] };
            for &(label, action) in &entries {
                let item = environment.CreateContextMenuItem(&HSTRING::from(core_vault::lang::tr(label)), None, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_COMMAND)?;
                let hooks = hooks.clone();
                let kept = if action == KEEP.1 { value.clone() } else { String::new() };
                let mut token = 0i64;
                item.add_CustomItemSelected(
                    &CustomItemSelectedEventHandler::create(Box::new(move |_, _| {
                        (hooks.emit)(PaneEvent::Menu { id: hooks.id.clone(), action: action.to_string(), value: kept.clone() });
                        Ok(())
                    })),
                    &mut token,
                )?;
                items.InsertValueAtIndex(count, &item)?;
                count += 1;
            }
            // A native menu cannot be driven by a test: record it and keep it closed.
            #[cfg(feature = "e2e")]
            {
                *crate::e2e::MENU.lock() = entries.iter().map(|(label, _)| core_vault::lang::tr(label).to_string()).collect();
                *crate::e2e::CLICKED.lock() = value.clone();
                args.SetHandled(true)?;
            }
            Ok(())
        })),
        &mut token,
    )
}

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

unsafe fn ask_process(platform: &PlatformWebview, reply: Sender<u32>) -> windows_core::Result<()> {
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

/// Silence one tab (the others keep playing).
pub fn set_muted(platform: &PlatformWebview, muted: bool) {
    // SAFETY: called by `with_webview` on the owning thread.
    let _ = unsafe {
        platform.controller().CoreWebView2().and_then(|core| core.cast::<ICoreWebView2_8>()).and_then(|core| core.SetIsMuted(muted))
    };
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

/// The engine's auto dark mode: it recolours the page but not its pictures and video.
unsafe fn engine_dark(core: &ICoreWebView2, on: bool) -> windows_core::Result<()> {
    core.CallDevToolsProtocolMethod(
        &HSTRING::from("Emulation.setAutoDarkModeOverride"),
        &HSTRING::from(if on { r#"{"enabled":true}"# } else { "{}" }),
        &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(()))),
    )
}

/// Register the document-start script that keeps this pane dark across navigations.
unsafe fn keep_dark(core: &ICoreWebView2, pane: &str) -> windows_core::Result<()> {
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

fn read_stream(stream: &IStream) -> windows_core::Result<Vec<u8>> {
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
