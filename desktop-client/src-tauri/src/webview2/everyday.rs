//! What every browser does with a page: search in it, print it, make it larger or smaller.

use super::*;
use parking_lot::Mutex;
use std::collections::BTreeMap;
use webview2_com::{ContentLoadingEventHandler, FindStartCompletedHandler, ZoomFactorChangedEventHandler};

/// The sizes a page steps through, in percent.
const STEPS: [u16; 16] = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400];

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Zoom {
    In,
    Out,
    Reset,
}

fn percent(factor: f64) -> u16 {
    (factor * 100.0).round().clamp(1.0, 1000.0) as u16
}

/// The next size up or down from `now`, which may stand between two steps.
fn step(now: u16, zoom: Zoom) -> u16 {
    match zoom {
        Zoom::In => STEPS.iter().copied().find(|s| *s > now).unwrap_or(now.max(STEPS[STEPS.len() - 1])),
        Zoom::Out => STEPS.iter().rev().copied().find(|s| *s < now).unwrap_or(now.min(STEPS[0])),
        Zoom::Reset => 100,
    }
}

/// Site → its size, as other browsers have it: here only until the vault locks. What the user chose is kept in the
/// vault (see `site_zoom_keep`), if they left that on. What belongs to a page that leaves nothing behind is known by
/// its tab as well, and never kept.
static SIZES: Mutex<BTreeMap<String, u16>> = Mutex::new(BTreeMap::new());

/// Nothing may tell which sites were open.
pub fn forget_sizes() {
    SIZES.lock().clear();
}

/// The sizes the vault that was just opened knows.
pub fn know_sizes(known: impl Iterator<Item = (String, u16)>) {
    SIZES.lock().extend(known);
}

fn site_key(id: &str, ephemeral: bool, url: &str) -> Option<String> {
    let url = tauri::Url::parse(url).ok()?;
    let host = url.host_str()?;
    let host = host.strip_prefix("www.").unwrap_or(host);
    Some(if ephemeral { format!("{id} {host}") } else { host.to_string() })
}

unsafe fn size_now(controller: &ICoreWebView2Controller) -> windows_core::Result<u16> {
    let mut factor = 1.0;
    controller.ZoomFactor(&mut factor)?;
    Ok(percent(factor))
}

/// Give the page this size and remember it for its site. The engine tells nobody of a size it was given.
unsafe fn resize(controller: &ICoreWebView2Controller, id: &str, ephemeral: bool, size: u16) -> windows_core::Result<()> {
    let core = controller.CoreWebView2()?;
    if let Some(key) = site_key(id, ephemeral, &wide_string(|p| core.Source(p))?) {
        let mut sizes = SIZES.lock();
        if size == 100 {
            sizes.remove(&key);
        } else {
            sizes.insert(key, size);
        }
    }
    controller.SetZoomFactor(f64::from(size) / 100.0)
}

/// The key that means a change of size, wherever the keyboard has its plus: on a Turkish one it is Shift+4.
pub(super) fn zoom_key(vk: u32, ctrl: bool, shift: bool, alt: bool) -> Option<Zoom> {
    use windows::Win32::UI::Input::KeyboardAndMouse::VkKeyScanW;
    // SAFETY: looks a character up in the keyboard layout; no pointers involved.
    let writes = |c: char| u32::from(unsafe { VkKeyScanW(c as u16) } as u16) == vk | (u32::from(shift) << 8);
    if !ctrl || alt {
        return None;
    }
    match vk {
        0x6B | 0xBB => Some(Zoom::In),
        0x6D | 0xBD => Some(Zoom::Out),
        0x30 | 0x60 if !shift => Some(Zoom::Reset),
        _ if writes('+') => Some(Zoom::In),
        _ if writes('-') => Some(Zoom::Out),
        _ => None,
    }
}

/// A size key pressed in the page.
pub(super) unsafe fn zoom_by_key(controller: &ICoreWebView2Controller, hooks: &Hooks, zoom: Zoom) -> windows_core::Result<()> {
    let size = step(size_now(controller)?, zoom);
    resize(controller, &hooks.id, hooks.ephemeral, size)?;
    (hooks.emit)(PaneEvent::Zoom { id: hooks.id.clone(), percent: size, chosen: true });
    Ok(())
}

/// Follow the wheel, and give every site the size it had.
pub(super) unsafe fn zooming(controller: &ICoreWebView2Controller, core: &ICoreWebView2, hooks: &Shared) -> windows_core::Result<()> {
    let mut token = 0i64;
    let wheel = hooks.clone();
    controller.add_ZoomFactorChanged(
        &ZoomFactorChangedEventHandler::create(Box::new(move |controller, _| {
            let Some(controller) = controller else { return Ok(()) };
            let size = size_now(&controller)?;
            // Given back to the engine as well, or its next page would start at the size before.
            resize(&controller, &wheel.id, wheel.ephemeral, size)?;
            (wheel.emit)(PaneEvent::Zoom { id: wheel.id.clone(), percent: size, chosen: true });
            Ok(())
        })),
        &mut token,
    )?;
    let (hooks, controller) = (hooks.clone(), controller.clone());
    core.add_ContentLoading(
        &ContentLoadingEventHandler::create(Box::new(move |core, _| {
            let Some(core) = core else { return Ok(()) };
            let wanted = site_key(&hooks.id, hooks.ephemeral, &wide_string(|p| core.Source(p))?).and_then(|k| SIZES.lock().get(&k).copied()).unwrap_or(100);
            if size_now(&controller)? != wanted {
                controller.SetZoomFactor(f64::from(wanted) / 100.0)?;
                (hooks.emit)(PaneEvent::Zoom { id: hooks.id.clone(), percent: wanted, chosen: false });
            }
            Ok(())
        })),
        &mut token,
    )
}

/// Change the size of a page; `reply` gets the new one.
pub fn zoom(platform: &PlatformWebview, id: &str, ephemeral: bool, zoom: Zoom, reply: Sender<Option<u16>>) {
    let controller = platform.controller();
    // SAFETY: called by `with_webview` on the owning thread.
    let done = unsafe {
        size_now(&controller).and_then(|now| {
            let size = step(now, zoom);
            resize(&controller, id, ephemeral, size).map(|()| size)
        })
    };
    let _ = reply.send(done.ok());
}

/// Open the engine's own search bar over the page.
pub fn find(platform: &PlatformWebview, reply: Sender<bool>) {
    // SAFETY: called by `with_webview` on the owning thread.
    let _ = reply.send(unsafe { start_find(platform) }.is_ok());
}

unsafe fn start_find(platform: &PlatformWebview) -> windows_core::Result<()> {
    let core: ICoreWebView2_28 = platform.controller().CoreWebView2()?.cast()?;
    let options = core.cast::<ICoreWebView2_2>()?.Environment()?.cast::<ICoreWebView2Environment15>()?.CreateFindOptions()?;
    options.SetShouldHighlightAllMatches(true)?;
    // Nobody waits for the end: with nothing to look for yet the bar opens, but the search never completes.
    core.Find()?.Start(&options, &FindStartCompletedHandler::create(Box::new(|_| Ok(()))))
}

/// Open the print preview of the page.
pub fn print(platform: &PlatformWebview, reply: Sender<bool>) {
    // SAFETY: called by `with_webview` on the owning thread.
    let shown = unsafe {
        platform
            .controller()
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_16>())
            .and_then(|core| core.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_BROWSER))
    };
    let _ = reply.send(shown.is_ok());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_size_keys_are_those_of_every_browser() {
        assert_eq!(zoom_key(0xBB, true, false, false), Some(Zoom::In));
        assert_eq!(zoom_key(0x6D, true, false, false), Some(Zoom::Out));
        assert_eq!((zoom_key(0x30, true, false, false), zoom_key(0x60, true, false, false)), (Some(Zoom::Reset), Some(Zoom::Reset)));
        // AltGr writes; without Ctrl it is a letter like any other.
        assert_eq!((zoom_key(0xBB, true, false, true), zoom_key(0xBB, false, false, false)), (None, None));
        assert_eq!(zoom_key(0x41, true, false, false), None);
    }

    #[test]
    fn a_page_steps_through_the_usual_sizes_and_stops_at_the_ends() {
        assert_eq!((step(100, Zoom::In), step(100, Zoom::Out)), (110, 90));
        // The wheel can leave a size between two steps.
        assert_eq!((step(105, Zoom::In), step(105, Zoom::Out)), (110, 100));
        assert_eq!((step(400, Zoom::In), step(25, Zoom::Out)), (400, 25));
        assert_eq!((step(500, Zoom::In), step(20, Zoom::Out)), (500, 20));
        assert_eq!(step(175, Zoom::Reset), 100);
        assert_eq!(site_key("t1", false, "https://site.example/a?b=1").as_deref(), Some("site.example"));
        assert_eq!(site_key("t1", false, "https://www.site.example/").as_deref(), Some("site.example"), "as the vault names it");
        assert_eq!(site_key("t1", true, "https://site.example/a").as_deref(), Some("t1 site.example"));
        assert_eq!(site_key("t1", false, "about:blank"), None);
        assert_eq!((percent(1.1), percent(0.33), percent(0.0)), (110, 33, 1));
    }
}
