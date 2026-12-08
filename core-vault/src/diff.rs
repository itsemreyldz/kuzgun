//! What changed between two versions of a page, line by line.

use serde::Serialize;

/// Lines of each side that are compared; the rest of a longer page is ignored.
const MAX_LINES: usize = 1500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Change {
    Same,
    Added,
    Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Line {
    pub change: Change,
    pub text: String,
}

/// The lines of `before` and `after` in reading order, each marked.
pub fn lines(before: &[String], after: &[String]) -> Vec<Line> {
    let (a, b) = (&before[..before.len().min(MAX_LINES)], &after[..after.len().min(MAX_LINES)]);
    // common[i][j]: how many lines a[i..] and b[j..] share, in order.
    let width = b.len() + 1;
    let mut common = vec![0u16; (a.len() + 1) * width];
    for i in (0..a.len()).rev() {
        for j in (0..b.len()).rev() {
            common[i * width + j] =
                if a[i] == b[j] { common[(i + 1) * width + j + 1] + 1 } else { common[(i + 1) * width + j].max(common[i * width + j + 1]) };
        }
    }
    let line = |change, text: &String| Line { change, text: text.clone() };
    let (mut i, mut j, mut out) = (0, 0, Vec::new());
    while i < a.len() || j < b.len() {
        if i < a.len() && j < b.len() && a[i] == b[j] {
            out.push(line(Change::Same, &a[i]));
            (i, j) = (i + 1, j + 1);
        } else if i < a.len() && (j == b.len() || common[(i + 1) * width + j] >= common[i * width + j + 1]) {
            out.push(line(Change::Removed, &a[i]));
            i += 1;
        } else {
            out.push(line(Change::Added, &b[j]));
            j += 1;
        }
    }
    out
}

#[cfg(test)]
mod tests;
