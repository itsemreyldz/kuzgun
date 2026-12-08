//! The search index over the kept pages: SQLite FTS5 in memory only, built from
//! the decrypted files and dropped when the vault locks.

use core_vault::recall::{fold, Page, Query};
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::HashMap;

/// A page is not "about the same thing" below this similarity.
const NEAR: f32 = 0.35;
const SNIPPET_BEFORE: usize = 60;
const SNIPPET_CHARS: usize = 200;

#[derive(Debug, Serialize)]
pub struct Hit {
    pub url: String,
    pub title: String,
    pub snippet: String,
    pub seen_ms: u64,
}

pub struct Index {
    db: Connection,
    /// Row `n + 1` of the table is `pages[n]`; `None` once removed.
    pages: Vec<Option<Page>>,
    by_url: HashMap<String, usize>,
}

fn similarity(a: &[f32], b: &[f32]) -> f32 {
    let dot: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    let length = |v: &[f32]| v.iter().map(|x| x * x).sum::<f32>().sqrt();
    let by = length(a) * length(b);
    if by > 0.0 {
        dot / by
    } else {
        0.0
    }
}

/// The part of the page around the first word found.
fn snippet(text: &str, terms: &[String]) -> String {
    let folded = fold(text);
    let at = terms.iter().filter_map(|t| folded.find(t.as_str())).min().map_or(0, |byte| folded[..byte].chars().count());
    let from = at.saturating_sub(SNIPPET_BEFORE);
    let part: String = text.chars().skip(from).take(SNIPPET_CHARS).collect();
    let part = part.split_whitespace().collect::<Vec<_>>().join(" ");
    if from > 0 {
        format!("…{part}")
    } else {
        part
    }
}

impl Index {
    pub fn new(pages: Vec<Page>) -> rusqlite::Result<Index> {
        let db = Connection::open_in_memory()?;
        db.execute_batch("PRAGMA temp_store = MEMORY; CREATE VIRTUAL TABLE t USING fts5(title, body)")?;
        let mut index = Index { db, pages: Vec::new(), by_url: HashMap::new() };
        for page in pages {
            index.add(page)?;
        }
        Ok(index)
    }

    pub fn len(&self) -> usize {
        self.by_url.len()
    }

    pub fn add(&mut self, page: Page) -> rusqlite::Result<()> {
        self.remove(&page.url)?;
        let row = self.pages.len();
        self.db.execute("INSERT INTO t(rowid, title, body) VALUES (?1, ?2, ?3)", params![row as i64 + 1, fold(&page.title), fold(&page.text)])?;
        self.by_url.insert(page.url.clone(), row);
        self.pages.push(Some(page));
        Ok(())
    }

    pub fn remove(&mut self, url: &str) -> rusqlite::Result<()> {
        if let Some(row) = self.by_url.remove(url) {
            self.db.execute("DELETE FROM t WHERE rowid = ?1", params![row as i64 + 1])?;
            self.pages[row] = None;
        }
        Ok(())
    }

    fn rows(&self, expression: &str) -> rusqlite::Result<Vec<(usize, f64)>> {
        // The title counts for more than the body.
        let mut find = self.db.prepare_cached("SELECT rowid, bm25(t, 4.0, 1.0) FROM t WHERE t MATCH ?1")?;
        let rows = find.query_map(params![expression], |r| Ok((r.get::<_, i64>(0)? as usize - 1, r.get::<_, f64>(1)?)))?;
        rows.collect()
    }

    /// Pages holding more of the words come first, then by relevance.
    fn by_words(&self, terms: &[String]) -> rusqlite::Result<Vec<usize>> {
        // Terms are letters and digits only (`parse_query`), so quoting them is enough.
        let quoted: Vec<String> = terms.iter().map(|t| format!("\"{t}\"*")).collect();
        let mut matched: HashMap<usize, u32> = HashMap::new();
        for term in &quoted {
            for (row, _) in self.rows(term)? {
                *matched.entry(row).or_default() += 1;
            }
        }
        let mut found = self.rows(&quoted.join(" OR "))?;
        found.sort_by(|a, b| matched.get(&b.0).cmp(&matched.get(&a.0)).then(a.1.total_cmp(&b.1)));
        Ok(found.into_iter().map(|(row, _)| row).collect())
    }

    fn by_meaning(&self, vector: &[f32], model: &str) -> Vec<usize> {
        let mut near: Vec<(usize, f32)> = self
            .pages
            .iter()
            .enumerate()
            .filter_map(|(row, page)| page.as_ref().filter(|p| p.model == model && p.vector.len() == vector.len()).map(|p| (row, similarity(&p.vector, vector))))
            .filter(|(_, score)| *score >= NEAR)
            .collect();
        near.sort_by(|a, b| b.1.total_cmp(&a.1));
        near.into_iter().take(20).map(|(row, _)| row).collect()
    }

    /// `meaning` is the question's vector and the model that made it.
    pub fn search(&self, query: &Query, meaning: Option<(&[f32], &str)>, limit: usize) -> rusqlite::Result<Vec<Hit>> {
        let words = if query.terms.is_empty() { Vec::new() } else { self.by_words(&query.terms)? };
        let near = meaning.map(|(vector, model)| self.by_meaning(vector, model)).unwrap_or_default();
        let mut rows: Vec<usize> = if query.terms.is_empty() && near.is_empty() {
            // Only a time was named ("yesterday"): everything from it, newest first.
            let mut all: Vec<usize> = self.by_url.values().copied().collect();
            all.sort_by_key(|row| std::cmp::Reverse(self.pages[*row].as_ref().map_or(0, |p| p.seen_ms)));
            all
        } else {
            // Both lists vote by position, so neither score's scale matters.
            let mut votes: HashMap<usize, f32> = HashMap::new();
            for list in [&words, &near] {
                for (place, row) in list.iter().enumerate() {
                    *votes.entry(*row).or_default() += 1.0 / (60.0 + place as f32);
                }
            }
            let mut rows: Vec<(usize, f32)> = votes.into_iter().collect();
            rows.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
            rows.into_iter().map(|(row, _)| row).collect()
        };
        rows.retain(|row| self.pages[*row].as_ref().is_some_and(|p| p.seen_ms >= query.from_ms && p.seen_ms < query.to_ms));
        Ok(rows
            .into_iter()
            .take(limit)
            .filter_map(|row| self.pages[row].as_ref())
            .map(|p| Hit { url: p.url.clone(), title: p.title.clone(), snippet: snippet(&p.text, &query.terms), seen_ms: p.seen_ms })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core_vault::recall::parse_query;

    const DAY: u64 = 86_400_000;
    const NOW: u64 = 20_795 * DAY + DAY / 2;

    fn page(url: &str, title: &str, text: &str, days_ago: u64, vector: &[f32]) -> Page {
        Page { url: url.into(), title: title.into(), text: text.into(), seen_ms: NOW - days_ago * DAY, vector: vector.to_vec(), model: "m".into() }
    }

    fn shelf() -> Index {
        Index::new(vec![
            page("a", "Kahve demleme rehberi", "Filtre kahve için su sıcaklığı ve öğütme ayarı.", 6, &[1.0, 0.0]),
            page("b", "Çay üzerine", "Demleme süresi uzayınca çay acır. Kahve ise başka.", 1, &[0.0, 1.0]),
            page("c", "Elektrikli araçlar", "Şarj istasyonu fiyatları arttı.", 0, &[0.1, 0.1]),
        ])
        .unwrap()
    }

    fn urls(index: &Index, question: &str) -> Vec<String> {
        index.search(&parse_query(question, NOW, 0), None, 10).unwrap().into_iter().map(|h| h.url).collect()
    }

    #[test]
    fn finds_by_words_with_marks_and_endings_ignored() {
        let index = shelf();
        assert_eq!(urls(&index, "kahve"), ["a", "b"], "a title match comes first");
        assert_eq!(urls(&index, "ogutme sicakligi"), ["a"]);
        assert_eq!(urls(&index, "sarj fiyati"), ["c"]);
        assert_eq!(urls(&index, "demleme çay"), ["b", "a"], "two words beat one");
        assert!(urls(&index, "roket motoru").is_empty());
        let hit = &index.search(&parse_query("öğütme", NOW, 0), None, 1).unwrap()[0];
        assert!(hit.snippet.contains("öğütme"), "{}", hit.snippet);
    }

    #[test]
    fn a_named_time_narrows_the_answer() {
        let index = shelf();
        assert_eq!(urls(&index, "geçen hafta okuduğum kahve yazısı"), ["a"]);
        assert_eq!(urls(&index, "dün kahve"), ["b"]);
        assert_eq!(urls(&index, "bugün okuduklarım"), ["c"]);
    }

    #[test]
    fn meaning_finds_what_no_word_does_and_removed_pages_stay_gone() {
        let mut index = shelf();
        let query = parse_query("espresso", NOW, 0);
        assert!(index.search(&query, None, 10).unwrap().is_empty());
        let near = index.search(&query, Some((&[0.9, 0.1], "m")), 10).unwrap();
        assert_eq!(near[0].url, "a");
        assert!(index.search(&query, Some((&[0.9, 0.1], "another model")), 10).unwrap().is_empty());

        index.remove("a").unwrap();
        assert_eq!(urls(&index, "kahve"), ["b"]);
        assert_eq!(index.len(), 2);
        index.add(page("b", "Yenilendi", "Artık yalnız çay.", 0, &[])).unwrap();
        assert!(urls(&index, "kahve").is_empty());
        assert_eq!(index.len(), 2);
    }
}
