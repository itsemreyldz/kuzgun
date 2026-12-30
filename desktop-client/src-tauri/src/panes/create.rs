//! Making one page webview: its scripts, hooks and navigation checks.

use super::*;

pub(super) const PANE_SCRIPT: &str = r#"
(() => {
  if (window.__kuzgunPane) return;
  try { Object.defineProperty(window, '__kuzgunPane', { value: true }); } catch (_) { return; }
  const TOKEN = '__TOKEN__';
  // Capture what we need now so later page scripts cannot observe or tamper with it.
  const createEl = Document.prototype.createElement, setAttr = Element.prototype.setAttribute, click = HTMLElement.prototype.click;
  const press = (href, apart) => {
    try {
      const a = createEl.call(document, 'a');
      setAttr.call(a, 'href', href);
      if (apart) { setAttr.call(a, 'target', '_blank'); setAttr.call(a, 'rel', 'noopener'); }
      click.call(a);
    } catch (_) { /* best effort */ }
  };
  // Asked for as a new window: in the page's own place it would end a navigation under way, and a page with unsaved
  // text would ask whether to leave. The shell opens nothing. A site's own rules (CSP `sandbox`) can forbid new
  // windows without a word: until the shell has once said that it hears, a message it did not answer goes the old way.
  // What nobody waits for gets more time, so that it does not end a navigation which only holds the answer back.
  const LATER = { fp: 5000, form: 5000, film: 5000 };
  let heard = false, deaf = false, answered = 0;
  try { Object.defineProperty(window, '__kuzgunHeard', { value: (mark) => { heard = true; answered = mark; } }); } catch (_) { return; }
  // What the user would never learn was lost is asked about every time, and said again until the shell answers.
  const SURE = { copied: 3 };
  // Only on such a site: what can wait does so while the page is being left, or it would end the way to the address the
  // user gave. The page's own message looks like leaving as well. If the page stays after all, it speaks again.
  const LEAVING = 20000;
  let watching = false, mine = false, left = -1e9;
  const watch = () => {
    if (watching || heard) return;
    watching = true;
    addEventListener('beforeunload', () => { if (mine) mine = false; else left = performance.now(); }, true);
  };
  const old = (name, href) => {
    const wait = LATER[name] ? left + LEAVING - performance.now() : 0;
    if (wait > 0) return void setTimeout(old, wait + 50, name, href);
    mine = watching;
    press(href, false);
    setTimeout(() => { mine = false; }, 100);
  };
  const send = (name, query) => {
    const href = 'kuzgun-cmd://' + TOKEN + '/' + name + '?' + (query || '');
    if (heard && !SURE[name]) return press(href, true);
    if (deaf) return old(name, href);
    const mark = 1 + Math.floor(Math.random() * 1e9), once = href + '&once=' + mark;
    press(once, true);
    if (heard) {
      let left = SURE[name];
      const again = () => { if (answered !== mark && left-- > 0) { press(once, true); setTimeout(again, 400); } };
      return void setTimeout(again, 400);
    }
    setTimeout(watch, 300);
    setTimeout(() => { if (!heard) { deaf = true; old(name, once); } }, LATER[name] || 400);
  };

  // Right-button hold → radial command ring.
  let timer = null, sx = 0, sy = 0, swallow = false;
  const cancel = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
  addEventListener('mousedown', (e) => {
    if (e.button !== 2) return;
    sx = e.clientX; sy = e.clientY; cancel();
    timer = setTimeout(() => { timer = null; swallow = true; send('ring', 'x=' + sx + '&y=' + sy); }, 350);
  }, true);
  addEventListener('mousemove', (e) => { if (timer !== null && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); }, true);
  addEventListener('mouseup', (e) => { if (e.button === 2) cancel(); }, true);
  addEventListener('contextmenu', (e) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } else { cancel(); } }, true);

  // The engine does not say how a new page was asked for: the middle button on a link opens it behind
  // this one; with Shift it comes to the front. (Ctrl is read from the keyboard by the shell.)
  addEventListener('mousedown', (e) => {
    if (!e.isTrusted || e.shiftKey || e.button !== 1) return;
    if (e.composedPath().some((n) => n.localName === 'a' && n.href)) send('behind', '');
  }, true);

  // Browser shortcuts while a page has the keyboard. WebView2 handles these natively
  // before they reach the page; this is the path for the other engines.
  const KEYS = { t: 'new_tab', w: 'close_tab', l: 'focus_address', r: 'reload', d: 'bookmark', b: 'bookmarks', h: 'history', j: 'downloads', k: 'palette' };
  const SHIFT_KEYS = { n: 'new_private_tab', r: 'reload', t: 'reopen_tab', x: 'ghost', b: 'bookmarks_bar', f: 'calm' };
  const ALT_KEYS = { d: 'force_dark', s: 'read_area', q: 'qr_code', r: 'reading' };
  addEventListener('keydown', (e) => {
    if (!e.isTrusted) return;
    let name = null;
    if (e.altKey) {
      if (e.ctrlKey || e.shiftKey || e.metaKey) return;
      name = ALT_KEYS[String(e.key).toLowerCase()] || null;
    } else if (e.key === 'F5') name = 'reload';
    else if (!(e.ctrlKey || e.metaKey)) return;
    else if (e.key === 'Tab') name = e.shiftKey ? 'prev_tab' : 'next_tab';
    else name = (e.shiftKey ? SHIFT_KEYS : KEYS)[String(e.key).toLowerCase()] || null;
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    if (name === 'reload') location.reload(); else send('key', 'k=' + name);
  }, true);

  // Fingerprint probes reported by the guard script → X-Ray (batched).
  const queue = []; let flushTimer = null, pause = 300;
  // A page that goes on probing is reported in ever larger batches.
  const flush = () => { flushTimer = null; pause = Math.min(pause * 2, 4800); if (queue.length) send('fp', 'd=' + encodeURIComponent(JSON.stringify(queue.splice(0, 50)))); };
  try {
    Object.defineProperty(window, '__KUZGUN_FP__', {
      value: (api, href) => {
        if (queue.length < 200) queue.push([String(api).slice(0, 64), String(href).slice(0, 512)]);
        if (flushTimer === null) flushTimer = setTimeout(flush, pause);
      },
    });
  } catch (_) { /* already defined */ }

  __TOOLS__
})();
"#;

pub(super) fn pane_script(token: &str, tools: &ToolsConfig) -> String {
    // The token goes in first: text the user chose (site selectors) must never be rewritten.
    PANE_SCRIPT.replace("__TOKEN__", token).replace("__TOOLS__", &page_scripts::tools_install(tools))
}

pub(super) fn new_token() -> Result<String, String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| format!("no randomness: {e}"))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// What the vault says a new page should be created with.
#[derive(Default)]
pub(super) struct PageSetup {
    pub(super) identity: Option<HardwareProfile>,
    pub(super) guard_on: bool,
    pub(super) scripts: String,
    pub(super) tools: ToolsConfig,
}

pub(super) fn page_setup(state: &AppState, private: bool) -> PageSetup {
    let vault = state.vault.lock();
    let Some(data) = vault.as_ref().map(|v| v.data()) else {
        return PageSetup { guard_on: true, ..Default::default() };
    };
    let s = &data.settings;
    #[allow(unused_mut)]
    let mut config = PageScriptConfig {
        cookie_banners: s.cookie_banners,
        youtube: s.youtube_cleaner,
        search_cockpit: s.search_cockpit,
        accent: data.theme.page_accent().into(),
        skip: data.shield_exceptions.iter().cloned().chain(state.shield.paused()).collect(),
        ..Default::default()
    };
    // Test builds treat local test pages as the search engine / as YouTube.
    #[cfg(feature = "e2e")]
    {
        config.search_hosts = vec!["127.0.0.1".into()];
        config.youtube_hosts = vec!["localhost".into()];
    }
    PageSetup {
        identity: (s.fingerprint_guard && data.hardware_seed != 0).then(|| HardwareProfile::from_seed(data.hardware_seed)),
        guard_on: s.fingerprint_guard,
        scripts: page_scripts::bundle(&config),
        tools: pagetools::config(data, private),
    }
}

pub(super) fn handle_navigation(
    app: &AppHandle,
    entries: &Mutex<HashMap<String, PaneEntry>>,
    id: &str,
    token: &str,
    shield: &Shield,
    guards: &Guards,
    url: &Url,
) -> bool {
    if is_page_url(url.as_str()) {
        match guards.judge(id, url.as_str(), Instant::now()) {
            Verdict::Pass => {}
            held => return hold_navigation(app, entries, id, url.as_str(), held),
        }
    }
    // Not the Shield's doing: the page stays and the user is told why.
    if url.scheme() == "file" && !crate::local_files::allowed(url) {
        emit(app, &PaneEvent::LocalLink { id: id.to_string() });
        return false;
    }
    match decide_navigation(url, token, cfg!(debug_assertions), shield) {
        NavDecision::Allow => {
            if is_page_url(url.as_str()) {
                crate::passkeys::moved(app, id, url.as_str());
                if let Some(e) = entries.lock().get_mut(id) {
                    e.committed = url.to_string();
                    e.url = e.committed.clone();
                    e.blocked = None;
                    e.turn = e.turn.wrapping_add(1);
                }
                emit(app, &PaneEvent::Location { id: id.to_string(), url: url.to_string() });
            }
            true
        }
        NavDecision::Block => {
            crate::shield_changed(app);
            let current = {
                let mut m = entries.lock();
                match m.get_mut(id) {
                    Some(e) => {
                        e.blocked = Some(url.to_string());
                        e.url = e.committed.clone();
                        e.committed.clone()
                    }
                    None => String::new(),
                }
            };
            emit(app, &PaneEvent::Blocked { id: id.to_string(), url: url.to_string(), current });
            false
        }
        NavDecision::Command(cmd) => {
            match cmd {
                PaneCommand::Ring { x, y } => emit(app, &PaneEvent::Ring { id: id.to_string(), x, y }),
                PaneCommand::Behind => middle_pressed(id),
                PaneCommand::Key(Shortcut::Ghost) => emit(app, &PaneEvent::Ghost),
                PaneCommand::Key(action) => emit(app, &PaneEvent::Shortcut { id: id.to_string(), action }),
                PaneCommand::Fingerprint(list) => {
                    for (api, href) in list {
                        shield.report_fingerprint(&href, &api);
                    }
                    crate::shield_changed(app);
                }
                PaneCommand::Film(url) => emit(app, &PaneEvent::Film { id: id.to_string(), url }),
                // A page may say this whenever it likes; only a press in the small player itself brings a tab forward.
                PaneCommand::PlayerHome if crate::identity::pressed_just_now() => emit(app, &PaneEvent::PlayerHome { id: id.to_string() }),
                PaneCommand::PlayerHome => {}
                PaneCommand::Gesture(gesture) => emit(app, &PaneEvent::Gesture { id: id.to_string(), gesture }),
                PaneCommand::Peek { url, x, y } => emit(app, &PaneEvent::Peek { id: id.to_string(), url, x, y }),
                PaneCommand::Glance(url) => emit(app, &PaneEvent::Menu { id: id.to_string(), action: "glance".into(), value: url }),
                PaneCommand::Word { word, context, x, y } => {
                    emit(app, &PaneEvent::Word { id: id.to_string(), word, context, x, y })
                }
                PaneCommand::Form(form) => app.state::<AppState>().forms.keep(form),
                PaneCommand::VideoSpeed(speed) => {
                    let page = entries.lock().get(id).filter(|e| !e.private).map(|e| e.committed.clone());
                    if let Some(page) = page {
                        // Saving the vault must not happen inside the engine callback.
                        let app = app.clone();
                        std::thread::spawn(move || pagetools::remember_speed(&app.state::<AppState>(), &page, speed));
                    }
                }
                PaneCommand::Copied(address) => {
                    let (app, id) = (app.clone(), id.to_string());
                    pagetools::guard_copy(address, move |address, held| announce_swap(&app, &id, address, held));
                }
            }
            false // never actually navigate to the private scheme
        }
    }
}

/// Cancel a navigation the guards want changed. The address the UI may still echo
/// back is remembered as refused, so the next sync does not retry it.
pub(super) fn hold_navigation(app: &AppHandle, entries: &Mutex<HashMap<String, PaneEntry>>, id: &str, url: &str, held: Verdict) -> bool {
    let current = {
        let mut m = entries.lock();
        let Some(e) = m.get_mut(id) else { return false };
        e.blocked = Some(url.to_string());
        e.url = match &held {
            Verdict::Clean(clean) => clean.clone(),
            _ => e.committed.clone(),
        };
        e.url.clone()
    };
    match held {
        Verdict::Clean(clean) => {
            emit(app, &PaneEvent::Location { id: id.to_string(), url: current });
            // Not from inside the engine callback that is cancelling the old load.
            let (app, label) = (app.clone(), label(id));
            std::thread::spawn(move || {
                if let (Some(wv), Ok(clean)) = (app.get_webview(&label), Url::parse(&clean)) {
                    let _ = wv.navigate(clean);
                }
            });
        }
        Verdict::Warn(found) => emit(
            app,
            &PaneEvent::Lookalike {
                id: id.to_string(),
                url: url.to_string(),
                shown: found.shown,
                imitates: found.imitates.map(String::from),
            },
        ),
        Verdict::Insecure => emit(app, &PaneEvent::Insecure { id: id.to_string(), url: url.to_string() }),
        Verdict::Focus => emit(app, &PaneEvent::FocusHeld { id: id.to_string(), url: url.to_string() }),
        Verdict::Elsewhere => emit(app, &PaneEvent::Elsewhere { id: id.to_string(), url: url.to_string(), current }),
        Verdict::Pass => {}
    }
    false
}

pub(super) fn create_pane(
    app: &AppHandle,
    state: &AppState,
    id: &str,
    url: &str,
    (private, container, tunnel): (bool, &str, &str),
    rect: PaneRect,
    show: bool,
) -> Result<(), String> {
    let (window, own) = crate::small::home_of(app, id).ok_or("main window missing")?;
    let rect = own.unwrap_or(rect);
    let parsed = Url::parse(url).map_err(|e| e.to_string())?;
    let token = new_token()?;
    let setup = page_setup(state, private);

    let nav_app = app.clone();
    let nav_entries = state.panes.entries.clone();
    let nav_id = id.to_string();
    let nav_token = token.clone();
    #[cfg(windows)]
    let page_token = token.clone();
    let nav_shield = state.shield.clone();
    let nav_guards = state.panes.guards.clone();

    let title_app = app.clone();
    let title_entries = state.panes.entries.clone();
    let title_id = id.to_string();

    // Windows: start empty so the engine hooks are in place before the first request.
    let initial = if cfg!(windows) { Url::parse("about:blank").map_err(|e| e.to_string())? } else { parsed };

    let decoy = state.decoy_session.load(std::sync::atomic::Ordering::SeqCst);
    // A tunnelled page loads through its proxy or not at all.
    let route = if tunnel.is_empty() {
        state.panes.routed.lock().remove(id);
        None
    } else {
        state.panes.routed.lock().insert(id.to_string());
        match state.with_vault(|v| Ok(core_vault::addons::tunnel_address(v.data(), tunnel))) {
            Ok(Some(address)) => Some(address),
            _ => {
                emit(app, &PaneEvent::LoadError { id: id.to_string(), url: url.to_string(), code: "tunnel".into(), form: false });
                return Ok(());
            }
        }
    };
    let mut builder = page_profile(WebviewBuilder::new(label(id), WebviewUrl::External(initial)), state);
    let own = match &route {
        Some(address) => {
            builder = builder.additional_browser_args(&route::engine_args(&state.browser_args, address));
            Some(containers::tunnel_folder(&state.data_dir, container, id, address, decoy))
        }
        None => containers::folder(&state.data_dir, container, id, decoy),
    };
    if let Some(folder) = &own {
        // Extensions belong to the everyday profile.
        builder = builder.data_directory(folder.clone()).browser_extensions_enabled(false);
    }
    let mut builder = builder
        .incognito(private)
        // Ctrl with + − 0 or the wheel, as in every browser; the window library leaves it off.
        .zoom_hotkeys_enabled(true)
        .disable_drag_drop_handler() // let sites use normal HTML5 drag & drop / file drops
        .initialization_script(pane_script(&token, &setup.tools))
        .on_navigation(move |u| !leaving::said_already(&nav_id, u) && handle_navigation(&nav_app, &nav_entries, &nav_id, &nav_token, &nav_shield, &nav_guards, u))
        .initialization_script_for_all_frames(format!("{}();", page_scripts::VOLUME_JS.trim_end()))
        .on_document_title_changed(move |wv, title| {
            // Single-page apps (YouTube, …) change the URL without a navigation event; the title change catches them.
            if let Ok(u) = wv.url() {
                if is_page_url(u.as_str()) {
                    let changed = match title_entries.lock().get_mut(&title_id) {
                        // A navigation requested by the UI is still pending (url != committed): the old page's
                        // title change must not drag the address bar back.
                        Some(e) if e.url != u.as_str() && (e.committed.is_empty() || e.url == e.committed) => {
                            e.url = u.to_string();
                            e.committed = e.url.clone();
                            true
                        }
                        _ => false,
                    };
                    if changed {
                        emit(&title_app, &PaneEvent::Location { id: title_id.clone(), url: u.to_string() });
                    }
                }
            }
            emit(&title_app, &PaneEvent::Title { id: title_id.clone(), title: clip(&title, MAX_TITLE_CHARS) });
        });
    if setup.guard_on {
        builder = builder.initialization_script_for_all_frames(core_vault::identity::session_guard(setup.identity.as_ref()));
    }
    if !setup.scripts.is_empty() {
        builder = builder.initialization_script(setup.scripts);
    }
    #[cfg(not(windows))]
    {
        let popup_app = app.clone();
        let popup_shield = state.shield.clone();
        let popup_id = id.to_string();
        let (said_entries, said_token, said_guards) = (state.panes.entries.clone(), token.clone(), state.panes.guards.clone());
        builder = builder.on_new_window(move |u, _| {
            if u.scheme() == CMD_SCHEME {
                if u.host_str() == Some(said_token.as_str()) && leaving::hear(&popup_app, &popup_id, &u) {
                    handle_navigation(&popup_app, &said_entries, &popup_id, &said_token, &popup_shield, &said_guards, &u);
                }
                return tauri::webview::NewWindowResponse::Deny;
            }
            // These engines already require a user gesture for new windows.
            if let Popup::OpenTab(url) = popup_decision(u.as_str(), "", true, cfg!(debug_assertions), &popup_shield) {
                emit(&popup_app, &PaneEvent::OpenTab { behind: take_middle(&popup_id), id: popup_id.clone(), url, window: None });
            }
            tauri::webview::NewWindowResponse::Deny
        });
    }
    let wv = window
        .add_child(builder, LogicalPosition::new(rect.x, rect.y), LogicalSize::new(rect.w, rect.h))
        .map_err(|e| e.to_string())?;
    if !show {
        wv.hide().map_err(|e| e.to_string())?;
    }
    #[cfg(windows)]
    install_hooks(app, state, (id, page_token), url, (private || own.is_some(), crate::holding::is_ephemeral(private, container, tunnel)), setup.identity, &wv)?;
    Ok(())
}

#[cfg(windows)]
pub(super) fn install_hooks(
    app: &AppHandle,
    state: &AppState,
    (id, token): (&str, String),
    url: &str,
    (private, ephemeral): (bool, bool),
    identity: Option<HardwareProfile>,
    wv: &tauri::Webview,
) -> Result<(), String> {
    let resume_app = app.clone();
    let entries = state.panes.entries.clone();
    let entry_id = id.to_string();
    let event_app = app.clone();
    let levels = state.panes.audio.clone();
    let shield_app = app.clone();
    let download_app = app.clone();
    let begun_app = app.clone();
    let kept_entries = state.panes.entries.clone();
    let loaded_entries = state.panes.entries.clone();
    let refused_entries = state.panes.entries.clone();
    let refused_id = id.to_string();
    let kept_id = id.to_string();
    let (stayed_app, stayed_entries, stayed_id) = (app.clone(), state.panes.entries.clone(), id.to_string());
    let (said_app, said_entries, said_id) = (app.clone(), state.panes.entries.clone(), id.to_string());
    let (said_shield, said_guards) = (state.shield.clone(), state.panes.guards.clone());
    let (permit_app, permit_id) = (app.clone(), id.to_string());
    let hooks = crate::webview2::Hooks {
        id: id.to_string(),
        form: crate::webview2::form::Form::new(id),
        shield: state.shield.clone(),
        downloads: state.downloads.clone(),
        ephemeral,
        download_begun: Box::new(move |download| crate::holding::learn(&begun_app, download)),
        identity,
        force_dark: state.panes.dark.lock().contains(id)
            || (state.with_vault(|v| Ok(v.data().settings.auto_dark)).unwrap_or(false)
                && !state.panes.light.lock().contains(id)),
        muted: state.panes.audio.lock().get(id).is_some_and(|a| a.muted),
        pulse: state.pulse.clone(),
        resume_later: Box::new(move |download, wait| {
            let app = resume_app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(wait);
                let _ = app.run_on_main_thread(move || crate::webview2::resume_download(download));
            });
        }),
        permit: Box::new(move |what, asking| crate::site_control::judge(&permit_app, &permit_id, asking, what)),
        refused: Box::new(move |url| refused_entries.lock().get(&refused_id).is_some_and(|e| e.blocked.as_deref() == Some(url))),
        top_url: Box::new(move || entries.lock().get(&entry_id).map(|e| e.committed.clone()).unwrap_or_default()),
        emit: Box::new(move |event| {
            // The interface says when it opens no tab for a window; a lock leaves nobody to say it.
            if let PaneEvent::OpenTab { window: Some(window), .. } = &event {
                let (app, window) = (event_app.clone(), window.clone());
                std::thread::spawn(move || {
                    std::thread::sleep(crate::webview2::opened::PATIENCE);
                    let _ = app.run_on_main_thread(move || crate::webview2::opened::let_go(&window));
                });
            }
            // A reloaded page starts at full volume again.
            if let PaneEvent::Loaded { id } = &event {
                let url = loaded_entries.lock().get(id).map(|e| e.committed.clone());
                if let (Some(url), Some(wv)) = (url, webview(&event_app, id)) {
                    pagetools::refresh(&event_app.state::<AppState>(), &wv, &url);
                    crate::tint::read(&event_app, id);
                }
                // Anything but the page's own loudness is put back, louder or quieter.
                let volume = levels.lock().get(id).map(|a| a.volume);
                if let (Some(volume), Some(wv)) = (volume.filter(|v| *v != 100), webview(&event_app, id)) {
                    crate::tools::run_quietly(&wv, volume_script(volume));
                }
            }
            emit(&event_app, &event)
        }),
        document_kept: Box::new(move |document| {
            let mark = leaving::next_mark();
            if let Some(e) = kept_entries.lock().get_mut(&kept_id) {
                e.keep_document(document, mark);
            }
            mark
        }),
        stayed: Box::new(move || leaving::ended(&stayed_app, &stayed_entries, &stayed_id)),
        message: Box::new(move |url| {
            let Some(url) = Url::parse(url).ok().filter(|u| u.scheme() == CMD_SCHEME) else { return false };
            if url.host_str() == Some(token.as_str()) && leaving::hear(&said_app, &said_id, &url) {
                handle_navigation(&said_app, &said_entries, &said_id, &token, &said_shield, &said_guards, &url);
            }
            true
        }),
        shield_changed: Box::new(move || crate::shield_changed(&shield_app)),
        downloads_changed: Box::new(move || crate::downloads_changed(&download_app)),
    };
    // Private tabs run without extensions.
    let extensions = (state.extensions_on && !private).then(|| state.extensions.engine_set());
    let synced_app = app.clone();
    let target = url.to_string();
    let failed_app = app.clone();
    let failed_id = id.to_string();
    let (auto_dark, still) = state.with_vault(|v| Ok((v.data().settings.auto_dark, v.data().theme.motion == core_vault::migrator::Motion::Off))).unwrap_or_default();
    crate::identity::still(still);
    let light = crate::appearance::page_prefers_light(auto_dark);
    wv.with_webview(move |platform| {
        // A page in the wrong colours is still a page.
        let _ = crate::webview2::prefer_light(&platform, light);
        // Fail closed: a page that cannot be filtered is not loaded.
        let extensions = extensions.map(|set| {
            let report: crate::webview2::Report =
                Box::new(move |synced| synced_app.state::<AppState>().extensions.engine_synced(&synced));
            (set, report)
        });
        if crate::webview2::attach_and_load(&platform, hooks, &target, extensions).is_err() {
            emit(&failed_app, &PaneEvent::LoadError { id: failed_id, url: target, code: "engine".into(), form: false });
        }
    })
    .map_err(|e| e.to_string())
}
