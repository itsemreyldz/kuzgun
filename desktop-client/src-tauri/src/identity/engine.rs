//! The windows of the engine, as Windows tells about them.

use super::{keep, placed, throw, Rect, APP_ID, KEPT, PORTABLE, PRESSED, STILL};
use parking_lot::Mutex;
use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant},
};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE, HWND, LPARAM, POINT, RECT, WAIT_TIMEOUT, WPARAM},
    Graphics::{Dwm::DwmFlush, Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONEAREST}},
    Storage::EnhancedStorage::PKEY_AppUserModel_ID,
    System::{
        Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, StructuredStorage::PROPVARIANT, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
        LibraryLoader::GetModuleHandleW,
        Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
    },
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
        Input::KeyboardAndMouse::{GetMouseMovePointsEx, GMMP_USE_DISPLAY_POINTS, MOUSEMOVEPOINT},
        Shell::{ITaskbarList, PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow}, SetCurrentProcessExplicitAppUserModelID, TaskbarList},
        WindowsAndMessaging::*,
    },
};
use windows_core::{HSTRING, PCWSTR};

/// The icon group the build puts into the program.
const ICON: PCWSTR = PCWSTR(32512 as *const u16);

/// Closing the player hands the front to another window, and Windows may tell of that first.
const HANDOVER: Duration = Duration::from_millis(400);
/// From the press of a button in the player to the player's end.
const AFTER_PRESS: Duration = Duration::from_millis(800);

/// A window of the engine that is the small player.
struct Player {
    window: isize,
    /// Whether it is the window the user is in, and when it stopped being that.
    front: bool,
    left: Option<Instant>,
    /// When a mouse button last went down or up in it. A click does not bring this window to the front.
    pressed: Option<Instant>,
}

/// An engine process and what listens to it. Its handle stays open, so Windows cannot give its number to a stranger
/// whose windows would then be taken for ours.
struct Engine {
    pid: u32,
    process: isize,
    hooks: [isize; 3],
}

static PLAYERS: Mutex<Vec<Player>> = Mutex::new(Vec::new());
/// The player that is held now, and where it was taken.
static HELD: Mutex<Option<(isize, Rect)>> = Mutex::new(None);
/// Every new wish for the player's place ends the way to an older one.
static WISH: AtomicU64 = AtomicU64::new(0);
/// Engine processes already followed. One serves the interface and the pages; another account or a tunnel has its own.
static FOLLOWED: Mutex<Vec<Engine>> = Mutex::new(Vec::new());
/// Hears which window of any program comes to the front, only while a small player is open.
static FRONT: Mutex<Option<isize>> = Mutex::new(None);
/// KUZGUN's icon by size, loaded once each and kept: windows go on using the handle.
static ICONS: Mutex<Vec<(i32, isize)>> = Mutex::new(Vec::new());

pub(super) fn name_this_process() {
    // SAFETY: a plain call with a static string, made before any window exists.
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(APP_ID)) };
}

fn unhook(hook: isize) {
    // SAFETY: every hook is made and removed on the main thread.
    let _ = unsafe { UnhookWinEvent(HWINEVENTHOOK(hook as *mut _)) };
}

fn hook(from: u32, to: u32, pid: u32) -> isize {
    // SAFETY: `on_event` lives as long as the program; the events are queued to this thread.
    unsafe { SetWinEventHook(from, to, None, Some(on_event), pid, 0, WINEVENT_OUTOFCONTEXT) }.0 as isize
}

/// The front is followed for every program while there is a player: leaving it for another program is news too.
fn follow_front() {
    let wanted = !PLAYERS.lock().is_empty();
    let mut front = FRONT.lock();
    match *front {
        None if wanted => *front = Some(hook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, 0)),
        Some(old) if !wanted => {
            unhook(old);
            *front = None;
        }
        _ => {}
    }
}

/// Hear of the windows this page's engine opens. Called on the main thread, whose message loop delivers the news.
pub fn follow(core: &ICoreWebView2) {
    let mut pid = 0u32;
    // SAFETY: called by the code that owns `core`, on its thread.
    if unsafe { core.BrowserProcessId(&mut pid) }.is_err() || pid == 0 {
        return;
    }
    let mut followed = FOLLOWED.lock();
    if followed.iter().any(|e| e.pid == pid) {
        return;
    }
    followed.retain(|engine| {
        let process = HANDLE(engine.process as *mut _);
        // SAFETY: our own handle, closed exactly once, when the entry goes.
        let runs = unsafe { WaitForSingleObject(process, 0) } == WAIT_TIMEOUT;
        if !runs {
            engine.hooks.iter().copied().for_each(unhook);
            let _ = unsafe { CloseHandle(process) };
        }
        runs
    });
    // SAFETY: the handle is kept in the entry and closed above.
    let Ok(process) = (unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) }) else { return };
    followed.push(Engine {
        pid,
        process: process.0 as isize,
        hooks: [
            hook(EVENT_OBJECT_SHOW, EVENT_OBJECT_HIDE, pid),
            hook(EVENT_SYSTEM_MOVESIZESTART, EVENT_SYSTEM_MOVESIZEEND, pid),
            hook(EVENT_SYSTEM_CAPTURESTART, EVENT_SYSTEM_CAPTUREEND, pid),
        ],
    });
}

unsafe extern "system" fn on_event(_: HWINEVENTHOOK, event: u32, window: HWND, object: i32, child: i32, _: u32, time: u32) {
    if object != OBJID_WINDOW.0 || child != 0 || window.is_invalid() {
        return;
    }
    let known = PLAYERS.lock().iter().any(|p| p.window == window.0 as isize);
    match event {
        EVENT_OBJECT_SHOW if !known => opened(window),
        EVENT_OBJECT_HIDE if known => closed(window),
        EVENT_SYSTEM_MOVESIZESTART if known => taken(window),
        EVENT_SYSTEM_MOVESIZEEND if known => let_go(window, time),
        EVENT_SYSTEM_CAPTURESTART | EVENT_SYSTEM_CAPTUREEND if known => {
            PLAYERS.lock().iter_mut().filter(|p| p.window == window.0 as isize).for_each(|p| p.pressed = Some(Instant::now()));
        }
        EVENT_SYSTEM_FOREGROUND => {
            for player in PLAYERS.lock().iter_mut() {
                let front = player.window == window.0 as isize;
                if player.front && !front {
                    player.left = Some(Instant::now());
                }
                player.front = front;
            }
        }
        _ => {}
    }
}

fn rect_of(window: HWND) -> Option<Rect> {
    let mut r = RECT::default();
    // SAFETY: the out value outlives the call.
    unsafe { GetWindowRect(window, &mut r) }.ok()?;
    Some(Rect { left: r.left, top: r.top, right: r.right, bottom: r.bottom })
}

/// The part of the nearest screen that the taskbar leaves free.
fn work_of(at: Rect) -> Option<Rect> {
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    let asked = RECT { left: at.left, top: at.top, right: at.right, bottom: at.bottom };
    // SAFETY: the out value outlives the call. A screen that was taken away gives the nearest one.
    unsafe { GetMonitorInfoW(MonitorFromRect(&asked, MONITOR_DEFAULTTONEAREST), &mut info) }.as_bool().then(|| {
        let w = info.rcWork;
        Rect { left: w.left, top: w.top, right: w.right, bottom: w.bottom }
    })
}

/// The hand has it, also in the middle of a way to somewhere.
fn taken(window: HWND) {
    WISH.fetch_add(1, Ordering::SeqCst);
    *HELD.lock() = rect_of(window).map(|began| (window.0 as isize, began));
}

/// The last places of the pointer and when it was there, oldest first, as Windows itself remembers them. The window
/// cannot be asked: where Windows is set to draw an outline only, it moves once, at the end.
fn hand() -> Vec<(u64, i32, i32)> {
    let mut points = [MOUSEMOVEPOINT::default(); 32];
    let mut now = POINT::default();
    // SAFETY: the out values outlive the calls; the size is that of the elements.
    let read = unsafe {
        if GetCursorPos(&mut now).is_err() {
            return Vec::new();
        }
        let asked = MOUSEMOVEPOINT { x: now.x & 0xffff, y: now.y & 0xffff, ..Default::default() };
        GetMouseMovePointsEx(size_of::<MOUSEMOVEPOINT>() as u32, &asked, &mut points, GMMP_USE_DISPLAY_POINTS)
    };
    // Left of and above the first screen the numbers come round.
    let signed = |n: i32| if n > 0x7fff { n - 0x1_0000 } else { n };
    points.iter().take(read.max(0) as usize).rev().map(|p| (u64::from(p.time), signed(p.x), signed(p.y))).collect()
}

fn let_go(window: HWND, time: u32) {
    let held = HELD.lock().take().filter(|h| h.0 == window.0 as isize);
    let Some(at) = rect_of(window) else { return };
    let Some(work) = work_of(at) else { return lay(window, at, at) };
    // SAFETY: a question about a live window.
    let scale = unsafe { GetDpiForWindow(window) }.max(96) as f32 / 96.0;
    let began = held.map_or(at, |h| h.1);
    // One that was made larger or smaller was not thrown.
    let same = (began.width(), began.height()) == (at.width(), at.height());
    let speed = if held.is_some() && same { throw::speed(&hand(), u64::from(time)) } else { (0.0, 0.0) };
    let to = throw::landing(began, at, work, speed, scale);
    keep(|place| place.at = Some([to.left, to.top, to.right, to.bottom]));
    if to == at {
        return;
    }
    if STILL.load(Ordering::Relaxed) || !animated() {
        return lay(window, at, to);
    }
    glide(window, at, to);
}

/// Whether Windows itself is set to show movements.
fn animated() -> bool {
    let mut on = windows_core::BOOL(1);
    // SAFETY: the out value outlives the call.
    unsafe { SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, Some((&raw mut on).cast()), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)) }.is_err() || on.as_bool()
}

/// One short way, a step for each picture of the screen; the size stays, so the video is not drawn anew.
fn glide(window: HWND, from: Rect, to: Rect) {
    let wish = WISH.fetch_add(1, Ordering::SeqCst) + 1;
    let window = window.0 as isize;
    std::thread::spawn(move || {
        let begun = Instant::now();
        loop {
            let ms = begun.elapsed().as_secs_f32() * 1000.0;
            let part = throw::gone(ms);
            let at = |a: i32, b: i32| a + ((b - a) as f32 * part).round() as i32;
            if WISH.load(Ordering::SeqCst) != wish {
                return;
            }
            // SAFETY: moves the window only; for one that is gone it fails, and the way ends.
            let moved = unsafe { SetWindowPos(HWND(window as *mut _), None, at(from.left, to.left), at(from.top, to.top), 0, 0, SWP_NOACTIVATE | SWP_NOSIZE | SWP_NOZORDER) };
            if moved.is_err() || ms >= throw::WAY_MS {
                return;
            }
            // SAFETY: waits for the next picture. Where nothing is composed it fails at once, so a short rest instead.
            if unsafe { DwmFlush() }.is_err() {
                std::thread::sleep(Duration::from_millis(8));
            }
        }
    });
}

/// Move it if it is to lie elsewhere, and remember the place.
fn lay(window: HWND, now: Rect, to: Rect) {
    WISH.fetch_add(1, Ordering::SeqCst);
    if to != now {
        // SAFETY: asks the window's own thread to move it.
        let _ = unsafe { SetWindowPos(window, None, to.left, to.top, to.width(), to.height(), SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | SWP_NOZORDER) };
    }
    keep(|place| place.at = Some([to.left, to.top, to.right, to.bottom]));
}

/// Held by the corner it is nearest to, in the shape of its video.
pub(super) fn resize(percent: i32) -> bool {
    let Some(window) = PLAYERS.lock().last().map(|p| HWND(p.window as *mut _)) else { return false };
    let Some((now, work)) = rect_of(window).and_then(|now| Some((now, work_of(now)?))) else { return false };
    let width = work.width() * percent / 100;
    let right_side = now.left - work.left > work.right - now.right;
    let left = if right_side { now.right - width } else { now.left };
    let height = width * now.height() / now.width().max(1);
    let lower_half = now.top - work.top > work.bottom - now.bottom;
    let top = if lower_half { now.bottom - height } else { now.top };
    lay(window, now, placed(Rect { left, top, right: left + width, bottom: top + height }, now, work));
    true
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
        let front = unsafe { GetForegroundWindow() } == window;
        players.push(Player { window: window.0 as isize, front, left: None, pressed: None });
        drop(players);
        follow_front();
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
            // One that may go behind other windows keeps its button: the user needs a way back to it.
            if KEPT.lock().place.on_top {
                button(window, false);
            }
            return;
        }
        if let Ok(store) = SHGetPropertyStoreForWindow::<IPropertyStore>(window) {
            let _ = store.SetValue(&PKEY_AppUserModel_ID, &PROPVARIANT::from(APP_ID)).and_then(|()| store.Commit());
        }
    }
}

/// A button of its own on the taskbar, or none. Called on a thread that has begun COM.
fn button(window: HWND, on: bool) {
    // SAFETY: documented calls with a window handle; for one that is gone they do nothing.
    unsafe {
        if let Ok(bar) = CoCreateInstance::<_, ITaskbarList>(&TaskbarList, None, CLSCTX_INPROC_SERVER) {
            let _ = bar.HrInit().and_then(|()| if on { bar.AddTab(window) } else { bar.DeleteTab(window) });
        }
    }
}

/// KUZGUN's icon, drawn for the size this window's screen asks for.
pub fn dress(window: HWND) {
    // SAFETY: the icons are kept for the life of the program; posting hands over the handle only.
    unsafe {
        let dpi = GetDpiForWindow(window).max(96);
        for (which, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            if let Some(icon) = icon(GetSystemMetricsForDpi(metric, dpi)) {
                let _ = PostMessageW(Some(window), WM_SETICON, WPARAM(which as usize), LPARAM(icon));
            }
        }
    }
}

/// The drawing made for this size. A shared load would answer with whichever size was asked for first.
fn icon(size: i32) -> Option<isize> {
    let mut icons = ICONS.lock();
    if let Some((_, icon)) = icons.iter().find(|(known, _)| *known == size) {
        return Some(*icon);
    }
    // SAFETY: the icon group is part of this program.
    let icon = unsafe { LoadImageW(Some(GetModuleHandleW(None).ok()?.into()), ICON, IMAGE_ICON, size, size, LR_DEFAULTCOLOR) }.ok()?.0 as isize;
    icons.push((size, icon));
    Some(icon)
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
        work_of(left).map(|work| placed(left, now, work))
    });
    // SAFETY: asks the window's own thread to move it.
    unsafe {
        let _ = match target {
            // Moved first and sized after: on a screen of another scale the engine resizes the window as it arrives.
            Some(r) => SetWindowPos(window, Some(order(place.on_top)), r.left, r.top, 0, 0, quiet | SWP_NOSIZE)
                .and_then(|()| SetWindowPos(window, None, r.left, r.top, r.width(), r.height(), quiet | SWP_NOZORDER)),
            None if !place.on_top => SetWindowPos(window, Some(order(false)), 0, 0, 0, 0, quiet | SWP_NOMOVE | SWP_NOSIZE),
            None => Ok(()),
        };
    }
}

pub(super) fn lift(on: bool) {
    for player in PLAYERS.lock().iter() {
        // SAFETY: as in `put`.
        let _ = unsafe { SetWindowPos(HWND(player.window as *mut _), Some(order(on)), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | SWP_NOMOVE | SWP_NOSIZE) };
        if PORTABLE.load(Ordering::SeqCst) {
            let window = player.window;
            std::thread::spawn(move || {
                // SAFETY: COM is begun and ended on this thread.
                let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
                button(HWND(window as *mut _), !on);
                if com {
                    unsafe { CoUninitialize() };
                }
            });
        }
    }
}

fn closed(window: HWND) {
    let player = {
        let mut players = PLAYERS.lock();
        let Some(at) = players.iter().position(|p| p.window == window.0 as isize) else { return };
        players.remove(at)
    };
    follow_front();
    HELD.lock().take_if(|h| h.0 == window.0 as isize);
    // Closed by a press in it, or by a key while the user was in it. Anything else is the page taking its video back.
    let within = |at: Option<Instant>, time| at.is_some_and(|at| at.elapsed() < time);
    if player.front || within(player.left, HANDOVER) || within(player.pressed, AFTER_PRESS) {
        *PRESSED.lock() = Some(Instant::now());
    }
}
