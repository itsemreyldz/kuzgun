//! The page agent's hands and eyes: one command that runs `agent.js` in a tab.
//! Pages cannot call it (only the interface has IPC), and the interface asks the
//! user before every `click` and `fill`.

use crate::{panes, tools, AppState, CmdError, CmdResult};
use core_vault::page_scripts;
use serde_json::Value;
use tauri::{AppHandle, State};

const OPS: [&str; 6] = ["read", "tables", "controls", "pick", "click", "fill"];
const MAX_ARG_BYTES: usize = 8 * 1024;

#[tauri::command]
pub async fn agent_page(app: AppHandle, state: State<'_, AppState>, pane: String, op: String, args: Value) -> CmdResult<Value> {
    state.with_vault(|_| Ok(()))?;
    if !OPS.contains(&op.as_str()) || args.to_string().len() > MAX_ARG_BYTES {
        return Err(CmdError::new("invalid_input", "unknown request"));
    }
    let wv = panes::webview(&app, &pane).ok_or_else(|| CmdError::new("not_found", "the page is not open"))?;
    tools::evaluate_quietly(&wv, &page_scripts::agent(&op, &args), false)
}
