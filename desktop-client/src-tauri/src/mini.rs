//! Mini mode: the window becomes a small strip in the corner and, if wanted,
//! stays above other windows. Leaving it puts the window back where it was.

use parking_lot::Mutex;
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize};

use crate::{panes, CmdError, CmdResult};

const WIDTH: f64 = 460.0;
const HEIGHT: f64 = 56.0;
/// Kept clear of the screen edge and the taskbar, in logical pixels.
const MARGIN: (f64, f64) = (16.0, 64.0);
/// The normal window's smallest size, from `tauri.conf.json`.
fn smallest(app: &AppHandle) -> Option<LogicalSize<f64>> {
    let window = app.config().app.windows.iter().find(|w| w.label == panes::MAIN_LABEL)?;
    Some(LogicalSize::new(window.min_width?, window.min_height?))
}

struct Before {
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
    maximized: bool,
}

static BEFORE: Mutex<Option<Before>> = Mutex::new(None);

#[tauri::command]
pub async fn mini_mode(app: AppHandle, on: bool, on_top: bool) -> CmdResult<()> {
    let window = app.get_window(panes::MAIN_LABEL).ok_or_else(|| CmdError::internal("main window missing"))?;
    let fail = |e: tauri::Error| CmdError::internal(e);
    let mut before = BEFORE.lock();
    if on {
        if before.is_none() {
            let maximized = window.is_maximized().map_err(fail)?;
            if maximized {
                window.unmaximize().map_err(fail)?;
            }
            *before = Some(Before { size: window.inner_size().map_err(fail)?, position: window.outer_position().map_err(fail)?, maximized });
            window.set_min_size(None::<LogicalSize<f64>>).map_err(fail)?;
            window.set_size(LogicalSize::new(WIDTH, HEIGHT)).map_err(fail)?;
            if let Some(monitor) = window.current_monitor().map_err(fail)? {
                let scale = monitor.scale_factor();
                let (origin, size) = (monitor.position(), monitor.size());
                let x = origin.x + size.width as i32 - ((WIDTH + MARGIN.0) * scale) as i32;
                let y = origin.y + size.height as i32 - ((HEIGHT + MARGIN.1) * scale) as i32;
                window.set_position(PhysicalPosition::new(x, y)).map_err(fail)?;
            }
        }
        window.set_always_on_top(on_top).map_err(fail)?;
    } else if let Some(was) = before.take() {
        window.set_always_on_top(false).map_err(fail)?;
        window.set_size(was.size).map_err(fail)?;
        window.set_min_size(smallest(&app)).map_err(fail)?;
        window.set_position(was.position).map_err(fail)?;
        // The screen it came from may be gone by now.
        crate::rescue::main_window(&app);
        if was.maximized {
            window.maximize().map_err(fail)?;
        }
    }
    Ok(())
}
