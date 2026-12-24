//! The PDF studio: show pages, suggest what to black out, and write the marked copy.
//! Highlights and signatures are drawn on top, so text stays text. A redaction is
//! different: the new file is built from pictures only, so nothing hidden travels.
//! Everything happens in memory until the user chooses where to save.

use crate::{documents, ocr, station, CmdError, CmdResult};
use base64::Engine;
use core_vault::redact::{self, Finding};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

const MAX_PAGES: usize = 200;
const MAX_MARKS: usize = 2000;
const MAX_POINTS: usize = 20_000;
const MAX_NOTE: usize = 5_000;

fn base64() -> base64::engine::general_purpose::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

fn bytes_of(file: &str) -> CmdResult<Vec<u8>> {
    if file.len() > 200 * 1024 * 1024 {
        return Err(CmdError::new("invalid_input", "the file is too large"));
    }
    base64().decode(file).map_err(station::bad)
}

#[derive(Serialize)]
pub struct Page {
    png: String,
    pages: u32,
    width: f64,
    height: f64,
}

#[tauri::command]
pub async fn studio_page(file: String, page: u32) -> CmdResult<Page> {
    tauri::async_runtime::spawn_blocking(move || {
        let (png, pages, (width, height)) = documents::render_page(&bytes_of(&file)?, page).map_err(|_| station::bad("the document cannot be drawn"))?;
        Ok(Page { png: base64().encode(png), pages, width, height })
    })
    .await
    .map_err(CmdError::internal)?
}

/// Whether somebody has signed the document: any change makes such a signature void.
fn is_signed(document: &Document) -> bool {
    document.objects.values().any(|o| {
        let dictionary = match o {
            Object::Dictionary(d) => d,
            Object::Stream(s) => &s.dict,
            _ => return false,
        };
        dictionary.has(b"ByteRange") && dictionary.has(b"Contents")
    })
}

#[tauri::command]
pub async fn studio_signed(file: String) -> CmdResult<bool> {
    Ok(station::decode(&[file])?.first().is_some_and(is_signed))
}

/// The words of a page with their boxes, read by the OCR of Windows.
fn words_on(file: &str, page: u32) -> CmdResult<Vec<Vec<redact::Word>>> {
    let (png, _, _) = documents::render_page(&bytes_of(file)?, page).map_err(|_| station::bad("the document cannot be drawn"))?;
    let whole = ocr::Region { x: 0.0, y: 0.0, w: 1.0, h: 1.0 };
    let lines = ocr::recognise(&png, whole).map_err(|e| match e.as_str() {
        "no_ocr_language" => CmdError::new("no_ocr_language", e),
        _ => CmdError::new("ocr", e),
    })?;
    Ok(lines.into_iter().map(|(_, words)| words).collect())
}

/// Where the wanted words stand on a page.
#[tauri::command]
pub async fn studio_find(file: String, page: u32, words: String) -> CmdResult<Vec<redact::Place>> {
    tauri::async_runtime::spawn_blocking(move || Ok(redact::locate(&words_on(&file, page)?, &words))).await.map_err(CmdError::internal)?
}

/// Read the page with the OCR of Windows and point at what looks private.
#[tauri::command]
pub async fn studio_scan(file: String, page: u32) -> CmdResult<Vec<Finding>> {
    tauri::async_runtime::spawn_blocking(move || Ok(redact::find(&words_on(&file, page)?))).await.map_err(CmdError::internal)?
}

/// A highlight box or a pen stroke, in fractions of the page as it is shown.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Mark {
    Highlight { page: u32, x: f64, y: f64, w: f64, h: f64 },
    Ink { page: u32, points: Vec<(f64, f64)> },
    /// A comment that PDF readers show as a note on the page.
    Note { page: u32, x: f64, y: f64, text: String },
}

impl Mark {
    fn page(&self) -> u32 {
        match self {
            Mark::Highlight { page, .. } | Mark::Ink { page, .. } | Mark::Note { page, .. } => *page,
        }
    }
}

/// Where the shown page lies in the page's own coordinates.
struct Frame {
    left: f64,
    bottom: f64,
    width: f64,
    height: f64,
    rotate: i64,
}

impl Frame {
    /// `(u, v)`: fractions from the top left of the page as shown.
    fn point(&self, u: f64, v: f64) -> (f64, f64) {
        let (u, v) = (u.clamp(0.0, 1.0), v.clamp(0.0, 1.0));
        let (right, top) = (self.left + self.width, self.bottom + self.height);
        match self.rotate {
            90 => (self.left + v * self.width, self.bottom + u * self.height),
            180 => (right - u * self.width, self.bottom + v * self.height),
            270 => (right - v * self.width, top - u * self.height),
            _ => (self.left + u * self.width, top - v * self.height),
        }
    }
}

/// A page setting, looked for on the page and then up its parents.
fn inherited(document: &Document, page: ObjectId, key: &[u8]) -> Option<Object> {
    let mut node = document.get_dictionary(page).ok()?;
    for _ in 0..32 {
        if let Ok(value) = node.get(key) {
            return Some(document.dereference(value).ok()?.1.clone());
        }
        node = document.get_dictionary(node.get(b"Parent").ok()?.as_reference().ok()?).ok()?;
    }
    None
}

fn frame(document: &Document, page: ObjectId) -> CmdResult<Frame> {
    let area = inherited(document, page, b"CropBox").or_else(|| inherited(document, page, b"MediaBox"));
    let edges: Vec<f64> = area
        .and_then(|a| a.as_array().ok().map(|a| a.iter().filter_map(|n| n.as_float().ok().map(f64::from)).collect()))
        .unwrap_or_default();
    let [x0, y0, x1, y1] = edges[..] else { return Err(station::bad("a page without a size")) };
    let rotate = inherited(document, page, b"Rotate").and_then(|r| r.as_i64().ok()).unwrap_or(0).rem_euclid(360);
    Ok(Frame { left: x0.min(x1), bottom: y0.min(y1), width: (x1 - x0).abs(), height: (y1 - y0).abs(), rotate })
}

fn drawing(frame: &Frame, marks: &[&Mark]) -> String {
    use std::fmt::Write;
    let mut out = String::new();
    for mark in marks {
        match mark {
            Mark::Highlight { x, y, w, h, .. } => {
                let corners = [(*x, *y), (x + w, *y), (x + w, y + h), (*x, y + h)].map(|(u, v)| frame.point(u, v));
                let _ = write!(out, "q /KzMark gs 1 0.85 0 rg {:.2} {:.2} m", corners[0].0, corners[0].1);
                for (px, py) in &corners[1..] {
                    let _ = write!(out, " {px:.2} {py:.2} l");
                }
                out.push_str(" h f Q\n");
            }
            Mark::Ink { points, .. } => {
                let mut at = points.iter().map(|&(u, v)| frame.point(u, v));
                let Some((px, py)) = at.next() else { continue };
                let _ = write!(out, "q 0.05 0.1 0.45 RG 1.6 w 1 J 1 j {px:.2} {py:.2} m");
                for (px, py) in at {
                    let _ = write!(out, " {px:.2} {py:.2} l");
                }
                out.push_str(" S Q\n");
            }
            // An object of its own, not a drawing.
            Mark::Note { .. } => {}
        }
    }
    out
}

/// Text of a PDF in the one form that holds every letter.
fn any_letters(text: &str) -> Object {
    let bytes = [0xFE, 0xFF].into_iter().chain(text.encode_utf16().flat_map(u16::to_be_bytes)).collect();
    Object::String(bytes, lopdf::StringFormat::Hexadecimal)
}

fn add_notes(document: &mut Document, page: ObjectId, frame: &Frame, marks: &[&Mark]) -> CmdResult<()> {
    let mut notes = Vec::new();
    for mark in marks {
        let Mark::Note { x, y, text, .. } = mark else { continue };
        let (left, top) = frame.point(*x, *y);
        let text: String = text.chars().take(MAX_NOTE).collect();
        let note = document.add_object(dictionary! {
            "Type" => "Annot",
            "Subtype" => "Text",
            "Rect" => vec![Object::Real(left), Object::Real(top - 20.0), Object::Real(left + 20.0), Object::Real(top)],
            "Contents" => any_letters(&text),
            "Name" => "Note",
            "C" => vec![Object::Real(1.0), Object::Real(0.85), Object::Real(0.0)],
            // Printed with the page, and the same size whatever the zoom and turn.
            "F" => 28,
        });
        notes.push(Object::Reference(note));
    }
    if notes.is_empty() {
        return Ok(());
    }
    let mut all = match document.get_dictionary(page).map_err(station::bad)?.get(b"Annots") {
        Ok(there) => document.dereference(there).ok().and_then(|(_, o)| o.as_array().ok().cloned()).unwrap_or_default(),
        Err(_) => Vec::new(),
    };
    all.extend(notes);
    document.get_object_mut(page).and_then(Object::as_dict_mut).map_err(station::bad)?.set("Annots", all);
    Ok(())
}

/// Add the marks on top of the pages they belong to.
fn annotate(document: &mut Document, marks: &[Mark]) -> CmdResult<()> {
    let points: usize = marks.iter().map(|m| if let Mark::Ink { points, .. } = m { points.len() } else { 4 }).sum();
    if marks.is_empty() || marks.len() > MAX_MARKS || points > MAX_POINTS {
        return Err(CmdError::new("invalid_input", "no marks, or too many"));
    }
    let pages: Vec<ObjectId> = document.get_pages().into_values().collect();
    for (index, &page) in pages.iter().enumerate() {
        let on_page: Vec<&Mark> = marks.iter().filter(|m| m.page() as usize == index).collect();
        if on_page.is_empty() {
            continue;
        }
        let area = frame(document, page)?;
        add_notes(document, page, &area, &on_page)?;
        let drawn = drawing(&area, &on_page);
        if drawn.is_empty() {
            continue;
        }

        // The page gets its own copy of its resources, with the see-through ink added.
        let mut resources = inherited(document, page, b"Resources").and_then(|r| r.as_dict().ok().cloned()).unwrap_or_default();
        let mut states: Dictionary = resources
            .get(b"ExtGState")
            .ok()
            .and_then(|s| document.dereference(s).ok())
            .and_then(|(_, s)| s.as_dict().ok().cloned())
            .unwrap_or_default();
        states.set("KzMark", dictionary! { "Type" => "ExtGState", "ca" => 0.4_f32, "BM" => "Multiply" });
        resources.set("ExtGState", states);

        // Whatever state the page leaves behind must not move the marks.
        let before = document.add_object(Stream::new(dictionary! {}, b"q\n".to_vec()));
        let after = document.add_object(Stream::new(dictionary! {}, format!("\nQ\n{drawn}").into_bytes()));
        let dictionary = document.get_object_mut(page).and_then(Object::as_dict_mut).map_err(station::bad)?;
        let mut contents = vec![Object::Reference(before)];
        match dictionary.get(b"Contents") {
            Ok(Object::Array(list)) => contents.extend(list.clone()),
            Ok(one) => contents.push(one.clone()),
            Err(_) => {}
        }
        contents.push(Object::Reference(after));
        dictionary.set("Contents", contents);
        dictionary.set("Resources", resources);
    }
    Ok(())
}

/// `pages`: only these go into the copy, written like 1-3, 5.
#[tauri::command]
pub async fn studio_annotate(app: AppHandle, file: String, marks: Vec<Mark>, name: String, pages: Option<String>) -> CmdResult<Option<String>> {
    let mut document = station::decode(&[file])?.pop().ok_or_else(|| station::bad("empty"))?;
    if !marks.is_empty() || pages.is_none() {
        annotate(&mut document, &marks)?;
    }
    if let Some(ranges) = pages {
        document = station::keep_pages(document, &ranges)?;
    }
    station::save(&app, &name, document).await
}

/// One page of a redacted copy: a JPEG with the marks already burned in.
#[derive(Deserialize)]
pub struct Picture {
    jpeg: String,
    width: f64,
    height: f64,
}

/// Width, height and colour count of a JPEG.
fn jpeg_size(data: &[u8]) -> Option<(i64, i64, u8)> {
    if !data.starts_with(&[0xFF, 0xD8]) {
        return None;
    }
    let mut at = 2;
    while at + 9 < data.len() {
        if data[at] != 0xFF {
            return None;
        }
        let marker = data[at + 1];
        let length = usize::from(u16::from_be_bytes([data[at + 2], data[at + 3]]));
        // Start of frame (baseline, extended or progressive).
        if matches!(marker, 0xC0..=0xC2) {
            let height = i64::from(u16::from_be_bytes([data[at + 5], data[at + 6]]));
            let width = i64::from(u16::from_be_bytes([data[at + 7], data[at + 8]]));
            return Some((width, height, data[at + 9]));
        }
        at += 2 + length;
    }
    None
}

/// A document holding these pictures and nothing else.
fn pictures_only(pages: Vec<(Vec<u8>, f64, f64)>) -> CmdResult<Document> {
    if pages.is_empty() || pages.len() > MAX_PAGES {
        return Err(CmdError::new("invalid_input", "no pages, or too many"));
    }
    let mut document = Document::with_version("1.7");
    let tree = document.new_object_id();
    let mut kids = Vec::new();
    for (jpeg, width, height) in pages {
        let (pixels_x, pixels_y, colours) = jpeg_size(&jpeg).ok_or_else(|| station::bad("not a JPEG"))?;
        if colours != 3 || !(1.0..=20_000.0).contains(&width) || !(1.0..=20_000.0).contains(&height) {
            return Err(station::bad("an unexpected picture"));
        }
        let picture = Stream::new(
            dictionary! { "Type" => "XObject", "Subtype" => "Image", "Width" => pixels_x, "Height" => pixels_y, "ColorSpace" => "DeviceRGB", "BitsPerComponent" => 8, "Filter" => "DCTDecode" },
            jpeg,
        )
        .with_compression(false);
        let picture = document.add_object(picture);
        let content = document.add_object(Stream::new(dictionary! {}, format!("q {width:.2} 0 0 {height:.2} 0 0 cm /Im0 Do Q").into_bytes()));
        let page = document.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => tree,
            "MediaBox" => vec![0.into(), 0.into(), Object::Real(width), Object::Real(height)],
            "Contents" => content,
            "Resources" => dictionary! { "XObject" => dictionary! { "Im0" => picture } },
        });
        kids.push(Object::Reference(page));
    }
    let count = i64::try_from(kids.len()).map_err(station::bad)?;
    document.objects.insert(tree, Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => count }));
    let catalog = document.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
    document.trailer.set("Root", catalog);
    Ok(document)
}

#[tauri::command]
pub async fn studio_flatten(app: AppHandle, pages: Vec<Picture>, name: String) -> CmdResult<Option<String>> {
    let decoded = pages.into_iter().map(|p| Ok((bytes_of(&p.jpeg)?, p.width, p.height))).collect::<CmdResult<Vec<_>>>()?;
    station::save(&app, &name, pictures_only(decoded)?).await
}

#[cfg(test)]
mod tests;
