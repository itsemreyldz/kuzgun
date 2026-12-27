//! The windows of the engine, as Windows tells about them.

use super::{keep, placed, Rect, APP_ID, KEPT, PORTABLE, PRESSED};
use parking_lot::Mutex;
use std::{sync::atomic::Ordering, time::Instant};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
use windows::Win32::{
    Foundation::{HWND, LPARAM, POINT, RECT, WPARAM},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONEAREST},
    Storage::EnhancedStorage::PKEY_AppUserModel_ID,
    System::{
        Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, StructuredStorage::PROPVARIANT, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
        LibraryLoader::GetModuleHandleW,
        Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    },
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
        Shell::{ITaskbarList, PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow}, SetCurrentProcessExplicitAppUserModelID, TaskbarList},
        WindowsAndMessaging::*,
    },
};
use windows_core::{HSTRING, PCWSTR};

/// The icon group the build puts into the program.
const ICON: PCWSTR = PCWSTR(32512 as *const u16);

/// A window of the engine that is the small player, and whether the user was last in it.
struct Player {
    window: isize,
    front: bool,
}

static PLAYERS: Mutex<Vec<Player>> = Mutex::new(Vec::new());
/// Engine processes already followed. One serves the interface and the pages; another account or a tunnel has its own.
static FOLLOWED: Mutex<Vec<(u32, [isize; 3])>> = Mutex::new(Vec::new());

pub(super) fn name_this_process() {
    // SAFETY: a plain call with a static string, made before any window exists.
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(APP_ID)) };
}

fn alive(pid: u32) -> bool {
    // SAFETY: the handle is closed at once.
    unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).map(|h| windows::Win32::Foundation::CloseHandle(h)).is_ok() }
}

/// Hear of the windows this page's engine opens. Called on the main thread, whose message loop delivers the news.
pub fn follow(core: &ICoreWebView2) {
    let mut pid = 0u32;
    // SAFETY: called by the code that owns `core`, on its thread.
    if unsafe { core.BrowserProcessId(&mut pid) }.is_err() || pid == 0 {
        return;
    }
    let mut followed = FOLLOWED.lock();
    if followed.iter().any(|(known, _)| *known == pid) {
        return;
    }
    followed.retain(|(known, hooks)| {
        let stays = alive(*known);
        if !stays {
            for hook in hooks {
                // SAFETY: made on this same thread by the call below.
                let _ = unsafe { UnhookWinEvent(HWINEVENTHOOK(*hook as *mut _)) };
            }
        }
        stays
    });
    let hook = |from: u32, to: u32| {
        // SAFETY: `on_event` lives as long as the program; the events are queued to this thread.
        unsafe { SetWinEventHook(from, to, None, Some(on_event), pid, 0, WINEVENT_OUTOFCONTEXT) }.0 as isize
    };
    followed.push((
        pid,
        [
            hook(EVENT_OBJECT_SHOW, EVENT_OBJECT_HIDE),
            hook(EVENT_SYSTEM_MOVESIZEEND, EVENT_SYSTEM_MOVESIZEEND),
            hook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
        ],
    ));
}

unsafe extern "system" fn on_event(_: HWINEVENTHOOK, event: u32, window: HWND, object: i32, child: i32, _: u32, _: u32) {
    if object != OBJID_WINDOW.0 || child != 0 || window.is_invalid() {
        return;
    }
    let known = PLAYERS.lock().iter().any(|p| p.window == window.0 as isize);
    match event {
        EVENT_OBJECT_SHOW if !known => opened(window),
        EVENT_OBJECT_HIDE if known => closed(window),
        EVENT_SYSTEM_MOVESIZEEND if known => {
            if let Some(at) = rect_of(window) {
                keep(|place| place.at = Some([at.left, at.top, at.right, at.bottom]));
            }
        }
        EVENT_SYSTEM_FOREGROUND => PLAYERS.lock().iter_mut().for_each(|p| p.front = p.window == window.0 as isize),
        _ => {}
    }
}

fn rect_of(window: HWND) -> Option<Rect> {
    let mut r = RECT::default();
    // SAFETY: the out value outlives the call.
    unsafe { GetWindowRect(window, &mut r) }.ok()?;
    Some(Rect { left: r.left, top: r.top, right: r.right, bottom: r.bottom })
}

/// The engine showed a window of its own. Menus and tips are owned or tool windows; those are left alone.
fn opened(window: HWND) {
    // SAFETY: questions about a window; each answers nothing for one that is gone.
    let player = unsafe {
        if GetAncestor(window, GA_ROOT) != window || GetWindow(window, GW_OWNER).is_ok_and(|o| !o.is_invalid()) {
            return;
        }
        let style = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
        if style & WS_EX_TOOLWINDOW.0 != 0 {
            return;
        }
        let mut name = [0u16; 64];
        let read = GetClassNameW(window, &mut name).max(0) as usize;
        if !String::from_utf16_lossy(&name[..read]).starts_with("Chrome_WidgetWin_") {
            return;
        }
        // Developer tools are an ordinary window; what floats above the others is the small player.
        style & WS_EX_TOPMOST.0 != 0
    };
    if player {
        let mut players = PLAYERS.lock();
        // SAFETY: as above.
        players.retain(|p| unsafe { IsWindow(Some(HWND(p.window as *mut _))) }.as_bool());
        players.push(Player { window: window.0 as isize, front: false });
    }
    let window = window.0 as isize;
    // Another process answers these calls; the interface does not wait for it.
    std::thread::spawn(move || {
        let window = HWND(window as *mut _);
        // SAFETY: COM is begun and ended on this thread.
        let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
        name(window);
        dress(window);
        if player {
            title(window);
            put(window);
        }
        if com {
            unsafe { CoUninitialize() };
        }
    });
}

/// The same identity as KUZGUN's own windows. A portable copy has none to share, so there the player gets no button of
/// its own instead: it stays above the other windows and in Alt+Tab.
fn name(window: HWND) {
    // SAFETY: documented calls on a live window handle; a window that is gone makes them fail.
    unsafe {
        if PORTABLE.load(Ordering::SeqCst) {
            if let Ok(bar) = CoCreateInstance::<_, ITaskbarList>(&TaskbarList, None, CLSCTX_INPROC_SERVER) {
                let _ = bar.HrInit().and_then(|()| bar.DeleteTab(window));
            }
            return;
        }
        if let Ok(store) = SHGetPropertyStoreForWindow::<IPropertyStore>(window) {
            let _ = store.SetValue(&PKEY_AppUserModel_ID, &PROPVARIANT::from(APP_ID)).and_then(|()| store.Commit());
        }
    }
}

/// KUZGUN's icon, drawn for the size this window's screen asks for.
pub fn dress(window: HWND) {
    // SAFETY: shared icons belong to the module and are never destroyed; posting hands over the handle only.
    unsafe {
        let Ok(module) = GetModuleHandleW(None) else { return };
        let dpi = GetDpiForWindow(window).max(96);
        for (which, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            if let Ok(icon) = LoadImageW(Some(module.into()), ICON, IMAGE_ICON, size, size, LR_SHARED) {
                let _ = PostMessageW(Some(window), WM_SETICON, WPARAM(which as usize), LPARAM(icon.0 as isize));
            }
        }
    }
}

fn title(window: HWND) {
    let text = HSTRING::from(core_vault::lang::tr("Küçük oynatıcı · KUZGUN Lykia"));
    // SAFETY: the string outlives the call, which gives up on a window that does not answer.
    unsafe {
        SendMessageTimeoutW(window, WM_SETTEXT, WPARAM(0), LPARAM(text.as_ptr() as isize), SMTO_ABORTIFHUNG, 300, None);
    }
}

fn order(on_top: bool) -> HWND {
    if on_top { HWND_TOPMOST } else { HWND_NOTOPMOST }
}

/// As the user left it.
fn put(window: HWND) {
    let place = KEPT.lock().place;
    let quiet = SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
    let target = place.at.zip(rect_of(window)).and_then(|([left, top, right, bottom], now)| {
        let left = Rect { left, top, right, bottom };
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let asked = RECT { left: left.left, top: left.top, right: left.right, bottom: left.bottom };
        // SAFETY: the out value outlives the call. A screen that was taken away gives the nearest one.
        unsafe { GetMonitorInfoW(MonitorFromRect(&asked, MONITOR_DEFAULTTONEAREST), &mut info) }.as_bool().then(|| {
            let w = info.rcWork;
            placed(left, now, Rect { left: w.left, top: w.top, right: w.right, bottom: w.bottom })
        })
    });
    // SAFETY: asks the window's own thread to move it.
    unsafe {
        let _ = match target {
            Some(r) => SetWindowPos(window, Some(order(place.on_top)), r.left, r.top, r.width(), r.height(), quiet),
            None if !place.on_top => SetWindowPos(window, Some(order(false)), 0, 0, 0, 0, quiet | SWP_NOMOVE | SWP_NOSIZE),
            None => Ok(()),
        };
    }
}

pub(super) fn lift(on: bool) {
    for player in PLAYERS.lock().iter() {
        // SAFETY: as in `put`.
        let _ = unsafe { SetWindowPos(HWND(player.window as *mut _), Some(order(on)), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | SWP_NOMOVE | SWP_NOSIZE) };
    }
}

fn closed(window: HWND) {
    let front = {
        let mut players = PLAYERS.lock();
        let Some(at) = players.iter().position(|p| p.window == window.0 as isize) else { return };
        players.remove(at).front
    };
    let mut cursor = POINT::default();
    // SAFETY: the out value outlives the call.
    let over = unsafe { GetCursorPos(&mut cursor) }.is_ok()
        && rect_of(window).is_some_and(|r| (r.left..r.right).contains(&cursor.x) && (r.top..r.bottom).contains(&cursor.y));
    if front || over {
        *PRESSED.lock() = Some(Instant::now());
    }
}
