//! "Gamer Pulse": notice a full-screen game and get out of its way.
//!
//! Detection is event driven (Windows `SetWinEventHook`): the watcher thread is
//! blocked in `GetMessageW` and uses no CPU until the foreground window changes.
//! While active, the UI puts background tabs to sleep and downloads are slowed
//! so they do not make the game's ping jump.

use serde::Serialize;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

/// Download speed allowed while the mode is active (bytes per second).
pub const DOWNLOAD_LIMIT: u64 = 2 * 1024 * 1024;
/// Long enough to pay off what a fast line delivers between two progress reports,
/// short enough that servers do not drop the connection.
const MAX_PAUSE: Duration = Duration::from_secs(30);
const MIN_PAUSE: Duration = Duration::from_millis(100);
/// Unused budget older than this is forgotten, so it cannot be spent as a burst.
const WINDOW: Duration = Duration::from_secs(2);

// ───────────────────────────── switches ─────────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct PulseStatus {
    pub active: bool,
    /// The user's toolbar switch.
    pub manual: bool,
    /// A full-screen game is running.
    pub detected: bool,
}

#[derive(Default)]
pub struct Pulse {
    manual: AtomicBool,
    detected: AtomicBool,
    auto: AtomicBool,
}

impl Pulse {
    pub fn status(&self) -> PulseStatus {
        let manual = self.manual.load(Ordering::SeqCst);
        let detected = self.auto.load(Ordering::SeqCst) && self.detected.load(Ordering::SeqCst);
        PulseStatus { active: manual || detected, manual, detected }
    }

    pub fn active(&self) -> bool {
        self.status().active
    }

    pub fn set_manual(&self, on: bool) {
        self.manual.store(on, Ordering::SeqCst);
    }

    pub fn set_auto(&self, on: bool) {
        self.auto.store(on, Ordering::SeqCst);
    }

    pub fn set_detected(&self, on: bool) {
        self.detected.store(on, Ordering::SeqCst);
    }
}

// ───────────────────────────── detection logic ─────────────────────────────

/// What the foreground window looks like right now.
#[derive(Debug, Clone, Copy, Default)]
pub struct Observation {
    pub window: isize,
    /// KUZGUN itself.
    pub own: bool,
    /// Desktop, taskbar, task switcher, start menu.
    pub shell: bool,
    /// Borderless and covering its whole monitor.
    pub covers_monitor: bool,
    /// Windows reports exclusive Direct3D full screen.
    pub exclusive: bool,
}

impl Observation {
    fn is_game(&self) -> bool {
        !self.own && !self.shell && (self.covers_monitor || self.exclusive)
    }
}

/// Remembers the game so that alt-tabbing away from it does not end the mode.
#[derive(Default)]
pub struct Tracker {
    game: Option<isize>,
}

impl Tracker {
    pub fn game(&self) -> Option<isize> {
        self.game
    }

    /// `still_playing` answers for the remembered window: it exists and is either
    /// minimised or still full screen. Returns whether a game is running.
    pub fn update(&mut self, front: Observation, still_playing: impl Fn(isize) -> bool) -> bool {
        if front.is_game() {
            self.game = Some(front.window);
        } else if self.game.is_some_and(|g| !still_playing(g)) {
            self.game = None;
        }
        self.game.is_some()
    }
}

// ───────────────────────────── download throttle ─────────────────────────────

/// Rate limiter for one download, driven by its progress events.
#[derive(Debug, Clone, Copy)]
pub struct Throttle {
    since: Instant,
    bytes: u64,
}

impl Throttle {
    pub fn new(now: Instant, received: u64) -> Self {
        Self { since: now, bytes: received }
    }

    /// How long the transfer must pause for its average to stay within `limit`.
    pub fn pause_for(&mut self, now: Instant, received: u64, limit: u64) -> Option<Duration> {
        let earned = Duration::from_secs_f64(received.saturating_sub(self.bytes) as f64 / limit.max(1) as f64);
        let spent = now.saturating_duration_since(self.since);
        if earned > spent + MIN_PAUSE {
            return Some((earned - spent).min(MAX_PAUSE));
        }
        if spent > WINDOW {
            *self = Self::new(now, received);
        }
        None
    }
}

// ───────────────────────────── Windows watcher ─────────────────────────────

#[cfg(windows)]
pub use watcher::Watcher;

#[cfg(windows)]
mod watcher {
    use super::{Observation, Tracker};
    use std::{
        cell::{Cell, RefCell},
        sync::mpsc,
    };
    use windows::Win32::{
        Foundation::{HWND, LPARAM, RECT, WPARAM},
        Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        System::Threading::{GetCurrentProcessId, GetCurrentThreadId},
        UI::{
            Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
            Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN},
            WindowsAndMessaging::{
                DispatchMessageW, GetClassNameW, GetForegroundWindow, GetMessageW, GetWindowLongW, GetWindowRect,
                KillTimer, SetTimer, WM_TIMER,
                GetWindowThreadProcessId, IsIconic, IsWindow, PostThreadMessageW, EVENT_OBJECT_DESTROY,
                EVENT_OBJECT_LOCATIONCHANGE, EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZEEND,
                EVENT_SYSTEM_MINIMIZESTART, GWL_STYLE, MSG, OBJID_WINDOW, WINEVENT_OUTOFCONTEXT, WM_QUIT, WS_CAPTION,
            },
        },
    };

    const SHELL_CLASSES: [&str; 6] = [
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "XamlExplorerHostIslandWindow",
        "Windows.UI.Core.CoreWindow",
        "MultitaskingViewFrame",
    ];

    /// A window is often announced as foreground before it is visible, restyled and
    /// reported by `GetForegroundWindow`, and nothing else fires afterwards. Look once more.
    const SETTLE_MS: u32 = 700;

    struct State {
        tracker: Tracker,
        playing: bool,
        on_change: Box<dyn FnMut(bool)>,
        /// Process-scoped hooks: moves of the front window, destruction of the game.
        front: (u32, HWINEVENTHOOK),
        game: (u32, HWINEVENTHOOK),
    }

    thread_local! {
        static STATE: RefCell<Option<State>> = const { RefCell::new(None) };
    }

    fn handle(raw: isize) -> HWND {
        HWND(raw as *mut _)
    }

    fn process_of(window: HWND) -> u32 {
        let mut pid = 0;
        // SAFETY: any window handle, valid or not, is accepted.
        unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
        pid
    }

    fn covers_monitor(window: HWND) -> bool {
        // SAFETY: plain queries; failures leave the zeroed values and return `false`.
        unsafe {
            let mut rect = RECT::default();
            let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            if GetWindowRect(window, &mut rect).is_err()
                || !GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &mut info).as_bool()
            {
                return false;
            }
            // A maximised window with an auto-hidden taskbar also fills the screen, but has a caption.
            let captioned = GetWindowLongW(window, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
            let m = info.rcMonitor;
            !captioned && rect.left <= m.left && rect.top <= m.top && rect.right >= m.right && rect.bottom >= m.bottom
        }
    }

    fn observe() -> Observation {
        // SAFETY: read-only queries about the current foreground window.
        unsafe {
            let window = GetForegroundWindow();
            if window.is_invalid() {
                return Observation { shell: true, ..Default::default() };
            }
            let mut class = [0u16; 64];
            let len = GetClassNameW(window, &mut class).max(0) as usize;
            let class = String::from_utf16_lossy(&class[..len]);
            Observation {
                window: window.0 as isize,
                own: process_of(window) == GetCurrentProcessId(),
                shell: SHELL_CLASSES.contains(&class.as_str()),
                covers_monitor: covers_monitor(window),
                exclusive: SHQueryUserNotificationState().is_ok_and(|s| s == QUNS_RUNNING_D3D_FULL_SCREEN),
            }
        }
    }

    fn still_playing(raw: isize) -> bool {
        let window = handle(raw);
        // SAFETY: `IsWindow` first; a dead handle is simply "not playing".
        unsafe { IsWindow(Some(window)).as_bool() && (IsIconic(window).as_bool() || covers_monitor(window)) }
    }

    /// Point a process-scoped hook at `pid` (0: remove it).
    fn follow(slot: &mut (u32, HWINEVENTHOOK), pid: u32, event: u32) {
        if slot.0 == pid {
            return;
        }
        // SAFETY: hooks are created and removed on this thread only.
        unsafe {
            if !slot.1.is_invalid() {
                let _ = UnhookWinEvent(slot.1);
            }
            slot.1 = if pid == 0 {
                HWINEVENTHOOK::default()
            } else {
                SetWinEventHook(event, event, None, Some(on_event), pid, 0, WINEVENT_OUTOFCONTEXT)
            };
        }
        slot.0 = pid;
    }

    fn evaluate() {
        STATE.with(|cell| {
            // Re-entrancy cannot happen (out-of-context events are queued), but never panic in a callback.
            let Ok(mut guard) = cell.try_borrow_mut() else { return };
            let Some(state) = guard.as_mut() else { return };
            let front = observe();
            let playing = state.tracker.update(front, still_playing);
            let front_pid = if front.shell || front.own { 0 } else { process_of(handle(front.window)) };
            let game_pid = state.tracker.game().map_or(0, |g| process_of(handle(g)));
            follow(&mut state.front, front_pid, EVENT_OBJECT_LOCATIONCHANGE);
            follow(&mut state.game, game_pid, EVENT_OBJECT_DESTROY);
            if playing != state.playing {
                state.playing = playing;
                (state.on_change)(playing);
            }
        });
    }

    /// (Re)arm the one-shot timer of this thread; it only exists after a window switch.
    fn look_again_shortly() {
        thread_local!(static TIMER: Cell<usize> = const { Cell::new(0) });
        // SAFETY: a thread timer without callback; it arrives in this thread's message loop.
        TIMER.with(|t| t.set(unsafe { SetTimer(None, t.get(), SETTLE_MS, None) }));
    }

    unsafe extern "system" fn on_event(
        _hook: HWINEVENTHOOK,
        event: u32,
        window: HWND,
        object: i32,
        _child: i32,
        _thread: u32,
        _time: u32,
    ) {
        let relevant = match event {
            EVENT_OBJECT_LOCATIONCHANGE => object == OBJID_WINDOW.0 && window == GetForegroundWindow(),
            EVENT_OBJECT_DESTROY => {
                object == OBJID_WINDOW.0
                    && STATE.with(|s| {
                        s.try_borrow().is_ok_and(|s| s.as_ref().is_some_and(|s| s.tracker.game() == Some(window.0 as isize)))
                    })
            }
            _ => true,
        };
        if relevant {
            evaluate();
        }
        if event == EVENT_SYSTEM_FOREGROUND || event == EVENT_SYSTEM_MINIMIZEEND {
            look_again_shortly();
        }
    }

    /// The watcher thread; dropping it removes the hooks and ends the thread.
    pub struct Watcher {
        thread: u32,
    }

    impl Watcher {
        pub fn start(on_change: impl FnMut(bool) + Send + 'static) -> Option<Self> {
            let (ready, started) = mpsc::channel();
            std::thread::Builder::new()
                .name("kuzgun-game-watch".into())
                .spawn(move || {
                    STATE.with(|s| {
                        *s.borrow_mut() = Some(State {
                            tracker: Tracker::default(),
                            playing: false,
                            on_change: Box::new(on_change),
                            front: (0, HWINEVENTHOOK::default()),
                            game: (0, HWINEVENTHOOK::default()),
                        });
                    });
                    // SAFETY: global hooks owned by this thread; they die with its message loop.
                    unsafe {
                        let hooks = [
                            (EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND),
                            (EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND),
                        ]
                        .map(|(from, to)| SetWinEventHook(from, to, None, Some(on_event), 0, 0, WINEVENT_OUTOFCONTEXT));
                        let _ = ready.send(GetCurrentThreadId());
                        evaluate();
                        let mut message = MSG::default();
                        while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                            if message.message == WM_TIMER && message.hwnd.is_invalid() {
                                let _ = KillTimer(None, message.wParam.0);
                                evaluate();
                            } else {
                                DispatchMessageW(&message);
                            }
                        }
                        for hook in hooks {
                            let _ = UnhookWinEvent(hook);
                        }
                    }
                })
                .ok()?;
            started.recv().ok().map(|thread| Self { thread })
        }
    }

    impl Drop for Watcher {
        fn drop(&mut self) {
            // SAFETY: posting to a thread id; harmless if the thread is gone.
            let _ = unsafe { PostThreadMessageW(self.thread, WM_QUIT, WPARAM(0), LPARAM(0)) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn front(window: isize, covers: bool) -> Observation {
        Observation { window, covers_monitor: covers, ..Default::default() }
    }

    #[test]
    fn a_full_screen_game_is_remembered_until_it_ends() {
        let mut t = Tracker::default();
        assert!(!t.update(front(1, false), |_| false));
        assert!(t.update(front(7, true), |_| true));
        assert!(t.update(front(2, false), |g| g == 7), "alt-tab away: the game is still there");
        assert!(t.update(Observation { own: true, window: 3, ..Default::default() }, |_| true));
        assert!(!t.update(front(7, false), |_| false), "switched to a window, or closed");
        assert_eq!(t.game(), None);
    }

    #[test]
    fn exclusive_full_screen_counts_and_our_own_or_the_desktop_never_do() {
        let mut t = Tracker::default();
        let own = Observation { own: true, covers_monitor: true, window: 1, ..Default::default() };
        let desktop = Observation { shell: true, covers_monitor: true, window: 2, ..Default::default() };
        assert!(!t.update(own, |_| false) && !t.update(desktop, |_| false));
        assert!(t.update(Observation { exclusive: true, window: 5, ..Default::default() }, |_| true));
    }

    #[test]
    fn manual_and_automatic_switches_combine() {
        let p = Pulse::default();
        p.set_detected(true);
        assert!(!p.active(), "detection is ignored while automatic mode is off");
        p.set_auto(true);
        assert_eq!(p.status(), PulseStatus { active: true, manual: false, detected: true });
        p.set_detected(false);
        p.set_manual(true);
        assert_eq!(p.status(), PulseStatus { active: true, manual: true, detected: false });
    }

    #[test]
    fn a_fast_download_is_paused_to_the_limit_and_a_slow_one_is_not() {
        let t0 = Instant::now();
        let at = |ms| t0 + Duration::from_millis(ms);
        let mut t = Throttle::new(t0, 0);
        assert_eq!(t.pause_for(at(500), 100, 1000), None);
        // 1500 bytes at 1000 B/s should have taken 1.5 s, not 0.5 s.
        let wait = t.pause_for(at(500), 1500, 1000).unwrap();
        assert!((wait.as_millis() as i64 - 1000).abs() <= 1, "{wait:?}");
        assert_eq!(t.pause_for(at(60_000), 1_000_000, 1000), Some(MAX_PAUSE));
        // An idle stretch does not become a burst allowance.
        let mut idle = Throttle::new(t0, 0);
        assert_eq!(idle.pause_for(at(10_000), 0, 1000), None);
        assert!(idle.pause_for(at(10_100), 5000, 1000).is_some());
    }

    /// WebView2 reports progress about every 500 ms of transfer, so on a fast line
    /// each report arrives with many seconds' worth of bytes already received.
    #[test]
    fn a_fast_line_still_averages_the_limit() {
        let t0 = Instant::now();
        let mut t = Throttle::new(t0, 0);
        let (mut elapsed, mut received) = (Duration::ZERO, 0u64);
        for _ in 0..50 {
            elapsed += Duration::from_millis(500);
            received += 10 * 1024 * 1024;
            elapsed += t.pause_for(t0 + elapsed, received, DOWNLOAD_LIMIT).unwrap_or_default();
        }
        let average = received as f64 / elapsed.as_secs_f64();
        assert!(average <= DOWNLOAD_LIMIT as f64 * 1.05, "{:.1} MB/s", average / 1_048_576.0);
    }
}
