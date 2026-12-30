use super::*;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst};

/// A clipboard in memory that counts who is inside.
#[derive(Default)]
struct Shared {
    text: Mutex<String>,
    inside: AtomicUsize,
    most_inside: AtomicUsize,
    openings: AtomicUsize,
    held_elsewhere: AtomicBool,
    /// Whoever opened it stays inside until this is false.
    stay: AtomicBool,
    panic_once: AtomicBool,
}

struct Fake(Arc<Shared>);
struct Inside(Arc<Shared>);

impl Board for Fake {
    type Open = Inside;
    fn open(&mut self) -> Option<Inside> {
        if self.0.held_elsewhere.load(SeqCst) {
            return None;
        }
        self.0.openings.fetch_add(1, SeqCst);
        let now = self.0.inside.fetch_add(1, SeqCst) + 1;
        self.0.most_inside.fetch_max(now, SeqCst);
        let inside = Inside(self.0.clone());
        assert!(!self.0.panic_once.swap(false, SeqCst), "asked for by a test");
        while self.0.stay.load(SeqCst) {
            std::thread::yield_now();
        }
        Some(inside)
    }
}

impl Drop for Inside {
    fn drop(&mut self) {
        self.0.inside.fetch_sub(1, SeqCst);
    }
}

impl Opened for Inside {
    fn text(&mut self) -> Option<Text> {
        Some(Zeroizing::new(self.0.text.lock().clone()))
    }
    fn put(&mut self, text: &str, _secret: bool) -> bool {
        *self.0.text.lock() = text.to_string();
        true
    }
    fn clear(&mut self) -> bool {
        self.put("", false)
    }
}

struct Trial {
    desk: &'static Desk,
    board: Arc<Shared>,
}

const LONG: Duration = Duration::from_secs(20);

impl Trial {
    fn new() -> Self {
        Trial { desk: Box::leak(Box::new(Desk::new())), board: Arc::default() }
    }
    fn ask(&self, wish: Wish, patience: Duration) -> Answer {
        self.desk.ask(|| Fake(self.board.clone()), wish, patience)
    }
    fn read(&self) -> Result<String, Trouble> {
        self.ask(Wish::Read, LONG).map(|t| t.expect("a text").to_string())
    }
    fn put(&self, text: &str, patience: Duration) -> Result<(), Trouble> {
        self.ask(Wish::Put { text: Zeroizing::new(text.into()), secret: false }, patience).map(drop)
    }
    fn until(&self, what: impl Fn(&Shared, &Line) -> bool) {
        let end = Instant::now() + LONG;
        while !what(&self.board, &self.desk.line.lock()) {
            assert!(Instant::now() < end, "it did not come to that");
            std::thread::yield_now();
        }
    }
}

#[test]
fn hundreds_at_once_go_in_one_after_another() {
    let trial = Trial::new();
    std::thread::scope(|s| {
        for n in 0..300 {
            let trial = &trial;
            s.spawn(move || match n % 3 {
                0 => trial.put(&format!("{n}"), LONG).unwrap_or_else(|t| assert_eq!(t, Trouble::Busy)),
                _ => drop(trial.read()),
            });
        }
    });
    assert_eq!(trial.board.most_inside.load(SeqCst), 1);
    assert_eq!(trial.board.inside.load(SeqCst), 0);
}

#[test]
fn reads_that_wait_together_share_one_look_and_see_what_was_written_before_them() {
    let trial = Trial::new();
    trial.board.stay.store(true, SeqCst);
    std::thread::scope(|s| {
        s.spawn(|| trial.put("first", LONG));
        trial.until(|b, l| b.inside.load(SeqCst) == 1 && l.waiting.is_empty());
        let readers: Vec<_> = (0..40).map(|_| s.spawn(|| trial.read())).collect();
        trial.until(|_, l| l.waiting.len() == 40);
        trial.board.stay.store(false, SeqCst);
        for reader in readers {
            assert_eq!(reader.join().unwrap(), Ok("first".into()));
        }
    });
    assert_eq!(trial.board.openings.load(SeqCst), 2, "one to write, one for forty reads");
}

#[test]
fn a_line_that_is_too_long_is_refused_at_once() {
    let trial = Trial::new();
    trial.board.stay.store(true, SeqCst);
    std::thread::scope(|s| {
        s.spawn(|| trial.read());
        trial.until(|b, _| b.inside.load(SeqCst) == 1);
        let waiting: Vec<_> = (0..LONGEST_LINE).map(|_| s.spawn(|| trial.read())).collect();
        trial.until(|_, l| l.waiting.len() == LONGEST_LINE);
        assert_eq!(trial.read(), Err(Trouble::Busy));
        trial.board.stay.store(false, SeqCst);
        assert!(waiting.into_iter().all(|w| w.join().unwrap().is_ok()));
    });
}

#[test]
fn a_clipboard_held_by_another_program_is_waited_for_but_not_for_ever() {
    let trial = Trial::new();
    trial.board.held_elsewhere.store(true, SeqCst);
    let asked = Instant::now();
    assert_eq!(trial.put("too late", Duration::from_millis(80)), Err(Trouble::Busy));
    assert!(asked.elapsed() < Duration::from_secs(5));
    std::thread::scope(|s| {
        let reader = s.spawn(|| trial.read());
        trial.until(|_, l| l.current.len() == 1);
        trial.board.held_elsewhere.store(false, SeqCst);
        assert_eq!(reader.join().unwrap(), Ok(String::new()), "what was given up is not written later");
    });
}

#[test]
fn a_lock_sends_away_all_who_wait() {
    let trial = Trial::new();
    trial.board.held_elsewhere.store(true, SeqCst);
    std::thread::scope(|s| {
        let reader = s.spawn(|| trial.read());
        trial.until(|_, l| l.current.len() == 1);
        let writer = s.spawn(|| trial.put("a secret", LONG));
        trial.until(|_, l| l.waiting.len() == 1);
        trial.desk.drop_waiting();
        assert_eq!(reader.join().unwrap(), Err(Trouble::Dropped));
        assert_eq!(writer.join().unwrap(), Err(Trouble::Dropped));
    });
    trial.board.held_elsewhere.store(false, SeqCst);
    assert_eq!(trial.read(), Ok(String::new()), "the secret never got there");
}

#[test]
fn only_our_own_text_is_taken_off() {
    let trial = Trial::new();
    let off = |texts: &[&str]| trial.ask(Wish::TakeOff(texts.iter().map(|t| blake3_hash(t.as_bytes())).collect()), LONG).map(drop);
    trial.put("the user's", LONG).unwrap();
    assert_eq!(off(&["a password"]), Ok(()));
    assert_eq!(trial.read(), Ok("the user's".into()));
    trial.put("a password", LONG).unwrap();
    assert_eq!(off(&["older", "a password"]), Ok(()));
    assert_eq!(trial.read(), Ok(String::new()));
}

#[test]
fn a_worker_that_died_is_replaced() {
    let trial = Trial::new();
    trial.board.panic_once.store(true, SeqCst);
    assert_eq!(trial.ask(Wish::Read, Duration::from_millis(80)).map(drop), Err(Trouble::Busy));
    trial.until(|_, l| l.worker.as_ref().is_some_and(|w| w.is_finished()));
    assert_eq!(trial.read(), Ok(String::new()));
}

#[cfg(all(windows, not(feature = "e2e")))]
mod real {
    use super::super::{station, *};
    use std::sync::mpsc;
    use windows::Win32::System::DataExchange::{CloseClipboard, IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW};
    use windows::{core::w, Win32::System::Diagnostics::Debug::{SetErrorMode, SEM_NOGPFAULTERRORBOX}};

    #[test]
    fn many_readers_at_once_do_not_end_the_program() {
        assert_eq!(station::run("clipboard::tests::real::inside_many_readers"), 0);
    }

    #[test]
    fn windows_keeps_a_second_thread_out_only_when_a_window_opened_it() {
        assert_eq!(station::run("clipboard::tests::real::inside_two_threads"), 0);
    }

    #[test]
    fn secrets_other_programs_and_locks_on_the_real_clipboard() {
        assert_eq!(station::run("clipboard::tests::real::inside_everyday"), 0);
    }

    #[test]
    #[ignore = "started by station::run"]
    fn inside_many_readers() {
        station::only_in_here();
        // SAFETY: only this short-lived process; a crash ends it without a window.
        unsafe { SetErrorMode(SEM_NOGPFAULTERRORBOX) };
        let texts = ["kısa 🙂".to_string(), "u".repeat(40_000)];
        set(&texts[1]).expect("written");
        let until = Instant::now() + Duration::from_secs(4);
        let reads: usize = std::thread::scope(|s| {
            s.spawn(|| {
                while Instant::now() < until {
                    for text in &texts {
                        set(text).expect("written");
                        std::thread::sleep(Duration::from_millis(3));
                    }
                }
            });
            let readers: Vec<_> = (0..12)
                .map(|_| {
                    s.spawn(|| {
                        let mut read = 0;
                        while Instant::now() < until {
                            let text = text().expect("always a text");
                            assert!(texts.contains(&text), "a text nobody wrote, {} long", text.len());
                            read += 1;
                        }
                        read
                    })
                })
                .collect();
            readers.into_iter().map(|r| r.join().expect("the reader lives")).sum()
        });
        println!("{reads} reads");
        assert!(reads > 1000);
    }

    /// Open it on a thread of its own, without a window as the old code did; whether that worked.
    fn opens_bare() -> bool {
        // SAFETY: closed again by the same thread.
        std::thread::spawn(|| unsafe { OpenClipboard(None).is_ok() && CloseClipboard().is_ok() }).join().unwrap()
    }

    #[test]
    #[ignore = "started by station::run"]
    fn inside_two_threads() {
        station::only_in_here();
        // SAFETY: opened and closed on this thread.
        unsafe { OpenClipboard(None).expect("opened") };
        assert!(opens_bare(), "the old way: another thread is let in, and what it closes is freed under the reader");
        let _ = unsafe { CloseClipboard() };
        let open = system::System.open().expect("opened with a window");
        assert!(!opens_bare(), "our way: kept out until we are done");
        drop(open);
        assert!(opens_bare());
    }

    #[test]
    #[ignore = "started by station::run"]
    fn inside_everyday() {
        station::only_in_here();
        // SAFETY: a constant, terminated name; asking for a format opens nothing.
        let marked = || unsafe { IsClipboardFormatAvailable(RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory"))) }.is_ok();
        println!("station: {}, left over from the test before: {}", station::station_name(), text().is_some_and(|t| t.starts_with("uu") || t.starts_with("kısa")));
        // The station, and what is on its clipboard, can outlive the test before.
        assert!(system::System.open().expect("opened").clear());
        assert_eq!(text(), None, "an empty clipboard has no text");
        set("düz").unwrap();
        assert!(!marked());
        set_secret("gizli").unwrap();
        assert!(marked());
        assert_eq!(text().unwrap().as_str(), "gizli");
        assert!(take_off(vec![blake3_hash(b"gizli")]));
        assert_eq!(text(), None);

        // Another program holds it for a moment, then for too long.
        let held = |time: Duration| {
            let (tell, told) = mpsc::channel();
            let thread = std::thread::spawn(move || {
                let _open = system::System.open().expect("held");
                tell.send(()).unwrap();
                std::thread::sleep(time);
            });
            told.recv().unwrap();
            thread
        };
        let other = held(Duration::from_millis(150));
        set("sonra").expect("written once the other program is done");
        other.join().unwrap();
        let other = held(PATIENCE + Duration::from_millis(500));
        assert_eq!(set("geç"), Err(Trouble::Busy));
        assert!(!take_off(vec![blake3_hash(b"sonra")]) || other.is_finished(), "not done is said");
        other.join().unwrap();
        assert_ne!(text().as_ref().map(|t| t.as_str()), Some("geç"), "what was given up is not written later");
    }
}
