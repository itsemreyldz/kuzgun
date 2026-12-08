//! Saved workflows: a list of page steps the user arranged. Kept in the vault.
//! Running them, and asking before anything is pressed or typed, is the interface's job.

use crate::migrator::VaultData;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};

pub const MAX_WORKFLOWS: usize = 30;
pub const MAX_STEPS: usize = 30;
const MAX_NAME: usize = 80;
const MAX_VALUE: usize = 2000;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepKind {
    /// Open an address in a new tab.
    Open,
    /// Take the page's text.
    #[default]
    Read,
    /// Take the elements a CSS selector finds.
    Pick,
    /// Give what was taken to the local model with an instruction.
    Ask,
    /// Press the element with this name.
    Click,
    /// Write into the field with this name.
    Fill,
    /// Put what was taken on a board.
    Note,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Step {
    pub kind: StepKind,
    /// The address, selector, instruction, element name or note title.
    pub value: String,
    /// What a `fill` step writes.
    pub extra: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Workflow {
    pub id: String,
    pub name: String,
    pub steps: Vec<Step>,
}

/// Add the workflow, or replace the one with the same id.
pub fn save(data: &mut VaultData, mut flow: Workflow) -> Result<()> {
    flow.name = flow.name.trim().chars().take(MAX_NAME).collect();
    let id_ok = !flow.id.is_empty() && flow.id.len() <= 32 && flow.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if !id_ok || flow.name.is_empty() {
        return Err(Error::InvalidInput("a workflow needs a name"));
    }
    if flow.steps.len() > MAX_STEPS || flow.steps.iter().any(|s| s.value.chars().count() > MAX_VALUE || s.extra.chars().count() > MAX_VALUE) {
        return Err(Error::InvalidInput("the workflow is too long"));
    }
    match data.workflows.iter().position(|f| f.id == flow.id) {
        Some(at) => data.workflows[at] = flow,
        None if data.workflows.len() < MAX_WORKFLOWS => data.workflows.push(flow),
        None => return Err(Error::InvalidInput("too many workflows")),
    }
    Ok(())
}

pub fn remove(data: &mut VaultData, id: &str) {
    data.workflows.retain(|f| f.id != id);
}

#[cfg(test)]
mod tests;
