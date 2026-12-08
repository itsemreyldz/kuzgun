//! Matching the engine's extensions to what KUZGUN wants installed.

use super::*;

/// Runs once with what the engine did.
pub type Report = Box<dyn FnOnce(Synced)>;

/// Collects the results of the asynchronous extension calls (main thread only).
pub(super) struct Pending {
    pub(super) left: Cell<usize>,
    pub(super) synced: RefCell<Synced>,
    pub(super) done: RefCell<Option<Report>>,
}

impl Pending {
    pub(super) fn finish(&self) {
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

pub(super) unsafe fn list_extensions(core: &ICoreWebView2, set: EngineSet, pending: std::rc::Rc<Pending>) -> windows_core::Result<()> {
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
