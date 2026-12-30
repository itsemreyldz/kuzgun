//! A window that a page opens with a size of its own is most often a sign-in: it answers the page that opened it
//! and closes itself. That needs the tie between the two, which an address opened in a tab does not have. So the
//! engine is given the new tab's view itself, and goes to the address there. Every rule of a page holds in it too:
//! the hooks are in place before it is given. Also here: a page that closes itself.

use super::*;
use std::{collections::HashMap, time::Duration};

/// A tab that has not come by then will not come. The page that opened it stands still until it has an answer.
pub const PATIENCE: Duration = Duration::from_secs(10);

struct Waiting {
    args: ICoreWebView2NewWindowRequestedEventArgs,
    deferral: ICoreWebView2Deferral,
    profile: String,
}

impl Drop for Waiting {
    fn drop(&mut self) {
        // SAFETY: only the thread that owns the engine's objects has this map.
        let _ = unsafe { self.deferral.Complete() };
    }
}

thread_local! {
    static WAITING: RefCell<HashMap<String, Waiting>> = RefCell::new(HashMap::new());
}

unsafe fn profile_of(core: &ICoreWebView2) -> windows_core::Result<String> {
    let profile = core.cast::<ICoreWebView2_13>()?.Profile()?;
    wide_string(|p| profile.ProfileName(p))
}

/// The id of the tab that is to become this window; `None` for an ordinary link to a new tab.
pub(super) unsafe fn hold(opener: Option<ICoreWebView2>, args: &ICoreWebView2NewWindowRequestedEventArgs) -> Option<String> {
    let features = args.WindowFeatures().ok()?;
    let mut sized = BOOL::default();
    features.HasSize(&mut sized).ok()?;
    if !sized.as_bool() {
        return None;
    }
    let profile = profile_of(&opener?).ok()?;
    let id = format!("w{:x}", std::time::UNIX_EPOCH.elapsed().ok()?.as_nanos());
    let waiting = Waiting { args: args.clone(), deferral: args.GetDeferral().ok()?, profile };
    WAITING.with_borrow_mut(|all| all.insert(id.clone(), waiting));
    Some(id)
}

/// Give this view to the page that waits for it. `false`: nobody does, and the address is to be opened as usual.
pub(super) unsafe fn give(core: &ICoreWebView2, hooks: &Shared) -> bool {
    let Some(waiting) = WAITING.with_borrow_mut(|all| all.remove(&hooks.id)) else { return false };
    // Another container or a private tab: the two must not know each other.
    profile_of(core).ok().as_ref() == Some(&waiting.profile) && waiting.args.SetNewWindow(core).is_ok()
}

/// No tab comes for this window: the page that opened it goes on without one. Nothing, if it has been given.
pub fn let_go(id: &str) {
    let waiting = WAITING.with_borrow_mut(|all| all.remove(id));
    drop(waiting);
}

/// A page that closes itself (`window.close()`): the window library takes the view away there and then and tells
/// nobody, and an empty tab would be left.
pub(super) unsafe fn closes_itself(core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let hooks = hooks.clone();
    let mut token = 0i64;
    core.add_WindowCloseRequested(
        &WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
            (hooks.emit)(PaneEvent::Gesture { id: hooks.id.clone(), gesture: "close".into() });
            Ok(())
        })),
        &mut token,
    )
}
