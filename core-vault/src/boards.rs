//! Project boards: cards laid out on a plane and joined by lines. Kept in the vault.

use crate::migrator::VaultData;
use crate::{Error, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const MAX_BOARDS: usize = 50;
pub const MAX_CARDS: usize = 100;
const MAX_NAME: usize = 80;
const MAX_TITLE: usize = 200;
const MAX_TEXT: usize = 8000;
const MAX_ROWS: usize = 50;
const MAX_COLUMNS: usize = 12;
const MAX_CELL: usize = 500;
const PLANE: i32 = 20_000;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CardKind {
    /// A live page.
    Web,
    #[default]
    Note,
    /// Words taken from a page or a PDF, with where from.
    Quote,
    Table,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct BoardCard {
    pub id: String,
    pub kind: CardKind,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub title: String,
    pub text: String,
    /// The page of a web card, or the source of a quotation.
    pub url: String,
    pub rows: Vec<Vec<String>>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Board {
    pub id: String,
    pub name: String,
    pub cards: Vec<BoardCard>,
    /// Pairs of card ids.
    pub links: Vec<(String, String)>,
    pub updated_ms: u64,
}

fn cut(text: &mut String, max: usize) {
    if let Some((at, _)) = text.char_indices().nth(max) {
        text.truncate(at);
    }
}

fn plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn web(url: &str) -> bool {
    url.len() <= 2048 && url::Url::parse(url).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
}

fn checked(mut board: Board) -> Result<Board> {
    board.name = board.name.trim().to_string();
    cut(&mut board.name, MAX_NAME);
    if !plain_id(&board.id) || board.name.is_empty() {
        return Err(Error::InvalidInput("a board needs a name"));
    }
    if board.cards.len() > MAX_CARDS {
        return Err(Error::InvalidInput("too many cards"));
    }
    let mut ids = HashSet::new();
    for card in &mut board.cards {
        if !plain_id(&card.id) || !ids.insert(card.id.clone()) {
            return Err(Error::InvalidInput("a card without its own id"));
        }
        card.x = card.x.clamp(-PLANE, PLANE);
        card.y = card.y.clamp(-PLANE, PLANE);
        card.w = card.w.clamp(160, 1200);
        card.h = card.h.clamp(100, 900);
        cut(&mut card.title, MAX_TITLE);
        cut(&mut card.text, MAX_TEXT);
        if !card.url.is_empty() && !web(&card.url) {
            card.url.clear();
        }
        card.rows.truncate(MAX_ROWS);
        for row in &mut card.rows {
            row.truncate(MAX_COLUMNS);
            row.iter_mut().for_each(|cell| cut(cell, MAX_CELL));
        }
    }
    // A line joins two different cards that are there, once.
    let mut joined = HashSet::new();
    board.links.retain(|(a, b)| a != b && ids.contains(a) && ids.contains(b) && joined.insert(if a < b { (a.clone(), b.clone()) } else { (b.clone(), a.clone()) }));
    Ok(board)
}

/// Add the board, or replace the one with the same id.
pub fn save(data: &mut VaultData, board: Board, now_ms: u64) -> Result<()> {
    let mut board = checked(board)?;
    board.updated_ms = now_ms;
    match data.boards.iter().position(|b| b.id == board.id) {
        Some(at) => data.boards[at] = board,
        None if data.boards.len() < MAX_BOARDS => data.boards.push(board),
        None => return Err(Error::InvalidInput("too many boards")),
    }
    Ok(())
}

/// A board from the user's other device: held to the same rules, and taken only
/// if it is newer than the one here. Whether anything changed.
pub fn receive(data: &mut VaultData, board: Board, now_ms: u64) -> Result<bool> {
    let mut board = checked(board)?;
    board.updated_ms = board.updated_ms.min(now_ms);
    match data.boards.iter().position(|b| b.id == board.id) {
        Some(at) if data.boards[at].updated_ms >= board.updated_ms => return Ok(false),
        Some(at) => data.boards[at] = board,
        None if data.boards.len() < MAX_BOARDS => data.boards.push(board),
        None => return Err(Error::InvalidInput("too many boards")),
    }
    Ok(true)
}

pub fn remove(data: &mut VaultData, id: &str) {
    data.boards.retain(|b| b.id != id);
}

#[cfg(test)]
mod tests;
