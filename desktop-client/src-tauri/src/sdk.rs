//! Third-party tools and themes (`core_vault::sdk`): install, run in the sandbox, and
//! the store, which is asked only when the user opens it.

use crate::{sandbox, tools, vault_commands::off_main, view, AppState, CmdError, CmdResult, VaultView};
use core_vault::sdk::{self, Colors, Entry, Field, FieldKind, Kind, Package};
use serde::Serialize;
use std::collections::BTreeMap;
use tauri::{AppHandle, State};

/// A package as the interface sees it: everything but the code.
#[derive(Serialize)]
pub struct Meta {
    id: String,
    name: String,
    version: String,
    author: String,
    description: String,
    kind: Kind,
    reads: Vec<String>,
    fields: Vec<Field>,
    colors: Option<Colors>,
}

impl From<&Package> for Meta {
    fn from(p: &Package) -> Self {
        Meta {
            id: p.id.clone(),
            name: p.name.clone(),
            version: p.version.clone(),
            author: p.author.clone(),
            description: p.description.clone(),
            kind: p.kind,
            reads: p.reads.clone(),
            fields: p.fields.clone(),
            colors: p.colors.clone(),
        }
    }
}

#[tauri::command]
pub fn sdk_list(state: State<'_, AppState>) -> CmdResult<Vec<Meta>> {
    state.with_vault(|v| Ok(v.data().addons.packages.iter().map(Meta::from).collect()))
}

/// What a package file holds, to be shown before it is installed.
#[tauri::command]
pub fn sdk_check(text: String) -> CmdResult<Meta> {
    Ok(Meta::from(&sdk::parse(text.as_bytes())?))
}

fn change(state: &AppState, edit: impl FnOnce(&mut core_vault::migrator::VaultData) -> core_vault::Result<()>) -> CmdResult<VaultView> {
    state.with_vault(|v| {
        edit(v.data_mut())?;
        v.save()?;
        Ok(view(v))
    })
}

#[tauri::command]
pub async fn sdk_install(app: AppHandle, text: String) -> CmdResult<VaultView> {
    let package = sdk::parse(text.as_bytes())?;
    off_main(&app, move |state| change(state, |d| sdk::install(d, package))).await
}

#[tauri::command]
pub async fn sdk_remove(app: AppHandle, id: String) -> CmdResult<VaultView> {
    off_main(&app, move |state| {
        change(state, |d| {
            sdk::remove(d, &id);
            Ok(())
        })
    })
    .await
}

#[tauri::command]
pub async fn sdk_theme(app: AppHandle, id: String) -> CmdResult<VaultView> {
    off_main(&app, move |state| change(state, |d| sdk::use_theme(d, &id))).await
}

/// What a tool receives: its fields by name, and the open page if it asked for it.
fn input(package: &Package, values: &BTreeMap<String, String>, page: Option<serde_json::Value>) -> serde_json::Value {
    let mut out = serde_json::Map::new();
    for field in &package.fields {
        let typed = values.get(&field.id).unwrap_or(&field.value);
        let value = match field.kind {
            // A comma is how many people write the decimal point.
            FieldKind::Number => typed.trim().replace(',', ".").parse::<f64>().ok().map_or(serde_json::Value::Null, |n| n.into()),
            _ => typed.clone().into(),
        };
        out.insert(field.id.clone(), value);
    }
    if let Some(page) = page {
        out.insert("page".into(), page);
    }
    out.into()
}

fn explain(failure: sandbox::Failure) -> CmdError {
    match failure {
        sandbox::Failure::Timeout => CmdError::new("tool_timeout", "the tool took too long"),
        sandbox::Failure::Memory => CmdError::new("tool_memory", "the tool wanted too much memory"),
        sandbox::Failure::TooMuchOutput => CmdError::new("tool_output", "the tool's answer is too long"),
        sandbox::Failure::Error(words) => CmdError::new("tool_error", words.chars().take(300).collect::<String>()),
    }
}

fn run(package: &Package, input: &serde_json::Value) -> CmdResult<String> {
    use base64::Engine;
    let input = input.to_string();
    if package.wasm.is_empty() {
        sandbox::run_js(&package.code, &input).map_err(explain)
    } else {
        let module = base64::engine::general_purpose::STANDARD.decode(&package.wasm).map_err(CmdError::internal)?;
        sandbox::run_wasm(&module, &input).map_err(explain)
    }
}

#[tauri::command]
pub async fn sdk_run(app: AppHandle, state: State<'_, AppState>, id: String, values: BTreeMap<String, String>, tab: Option<String>) -> CmdResult<String> {
    let package = state.with_vault(|v| {
        let found = v.data().addons.packages.iter().find(|p| p.id == id && p.kind == Kind::Tool);
        found.cloned().ok_or_else(|| CmdError::new("not_found", "no such tool is installed"))
    })?;
    let page = match (package.reads.is_empty(), tab) {
        (true, _) => None,
        (false, Some(tab)) => {
            let script = core_vault::addons::page_script("cards").ok_or_else(|| CmdError::new("engine", "no page reader"))?;
            Some(tools::evaluate_quietly(&tools::page(&app, &tab)?, script, false)?)
        }
        (false, None) => return Err(CmdError::new("tool_page", "this tool needs an open page")),
    };
    let input = input(&package, &values, page);
    tauri::async_runtime::spawn_blocking(move || run(&package, &input)).await.map_err(CmdError::internal)?
}

fn store_url(file: &str) -> (String, bool) {
    // Test builds may be pointed at a store on this computer.
    #[cfg(feature = "e2e")]
    if let Some(dir) = std::env::var_os("KUZGUN_E2E_PICK_DIR") {
        if let Ok(base) = std::fs::read_to_string(std::path::Path::new(&dir).join("store.txt")) {
            return (format!("{}{file}", base.trim()), false);
        }
    }
    (format!("{}{file}", sdk::STORE_URL), true)
}

fn download(file: &str) -> CmdResult<String> {
    let (url, https_only) = store_url(file);
    crate::addons::get(&url, https_only).ok_or_else(|| CmdError::new("network", "the store did not answer"))
}

fn listed() -> CmdResult<Vec<Entry>> {
    Ok(sdk::parse_index(download(sdk::INDEX_FILE)?.as_bytes())?)
}

#[tauri::command]
pub async fn sdk_store(state: State<'_, AppState>) -> CmdResult<Vec<Entry>> {
    state.with_vault(|_| Ok(()))?;
    tauri::async_runtime::spawn_blocking(listed).await.map_err(CmdError::internal)?
}

/// The package text of one listed entry, checked against the list. Not yet installed.
#[tauri::command]
pub async fn sdk_store_get(state: State<'_, AppState>, id: String) -> CmdResult<String> {
    state.with_vault(|_| Ok(()))?;
    tauri::async_runtime::spawn_blocking(move || {
        let entry = listed()?.into_iter().find(|e| e.id == id).ok_or_else(|| CmdError::new("not_found", "not in the store"))?;
        let text = download(&entry.file)?;
        sdk::check_download(&entry, text.as_bytes())?;
        Ok(text)
    })
    .await
    .map_err(CmdError::internal)?
}

#[cfg(test)]
mod tests;
