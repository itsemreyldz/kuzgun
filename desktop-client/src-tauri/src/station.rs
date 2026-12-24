//! The offline PDF station: join documents and take pages out of one. Files come
//! from the UI (dropped or picked there) and never leave this computer.

use crate::{tools, CmdError, CmdResult};
use base64::Engine;
use lopdf::{Document, Object, ObjectId};
use std::collections::{BTreeMap, BTreeSet};
use tauri::AppHandle;

const MAX_INPUT_BYTES: usize = 150 * 1024 * 1024;

pub(crate) fn bad(reason: impl ToString) -> CmdError {
    CmdError::new("bad_pdf", reason.to_string())
}

pub(crate) fn decode(files: &[String]) -> CmdResult<Vec<Document>> {
    if files.iter().map(String::len).sum::<usize>() > MAX_INPUT_BYTES / 3 * 4 {
        return Err(CmdError::new("invalid_input", "the files are too large"));
    }
    files
        .iter()
        .map(|data| {
            let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(bad)?;
            let document = Document::load_mem(&bytes).map_err(bad)?;
            if document.is_encrypted() {
                return Err(CmdError::new("pdf_locked", "password protected documents are not supported"));
            }
            Ok(document)
        })
        .collect()
}

/// All pages of all documents, in order.
fn merge(documents: Vec<Document>) -> CmdResult<Document> {
    let mut next = 1;
    let mut pages: Vec<(ObjectId, Object)> = Vec::new();
    let mut objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    for mut document in documents {
        document.renumber_objects_with(next);
        next = document.max_id + 1;
        for id in document.get_pages().into_values() {
            let mut page = document.get_dictionary(id).map_err(bad)?.clone();
            // Settings a page took from its old parents travel with it.
            let mut parent = page.get(b"Parent").and_then(Object::as_reference).ok();
            while let Some(id) = parent {
                let node = document.get_dictionary(id).map_err(bad)?;
                for key in [b"Resources".as_slice(), b"MediaBox", b"CropBox", b"Rotate"] {
                    if !page.has(key) {
                        if let Ok(value) = node.get(key) {
                            page.set(key, value.clone());
                        }
                    }
                }
                parent = node.get(b"Parent").and_then(Object::as_reference).ok();
            }
            pages.push((id, Object::Dictionary(page)));
        }
        objects.extend(document.objects);
    }

    let mut out = Document::with_version("1.7");
    // Old catalogs and page trees are left behind; everything else comes along.
    out.objects = objects
        .into_iter()
        .filter(|(_, o)| !matches!(o.type_name().ok(), Some(b"Catalog" | b"Pages" | b"Page" | b"Outlines" | b"Outline")))
        .collect();
    out.max_id = next - 1;
    let tree = out.new_object_id();
    let kids: Vec<Object> = pages.iter().map(|(id, _)| Object::Reference(*id)).collect();
    let count = i64::try_from(kids.len()).map_err(bad)?;
    for (id, mut page) in pages {
        page.as_dict_mut().map_err(bad)?.set("Parent", tree);
        out.objects.insert(id, page);
    }
    out.objects.insert(
        tree,
        Object::Dictionary(lopdf::dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => count }),
    );
    let catalog = out.add_object(lopdf::dictionary! { "Type" => "Catalog", "Pages" => tree });
    out.trailer.set("Root", catalog);
    out.prune_objects();
    out.renumber_objects();
    out.compress();
    Ok(out)
}

/// "1-3, 5" → {1,2,3,5}, within a document of `total` pages.
fn page_set(ranges: &str, total: u32) -> CmdResult<BTreeSet<u32>> {
    let invalid = || CmdError::new("invalid_input", "write pages like 1-3, 5");
    let mut out = BTreeSet::new();
    for part in ranges.split(',').map(str::trim).filter(|p| !p.is_empty()) {
        let (from, to) = part.split_once('-').unwrap_or((part, part));
        let from: u32 = from.trim().parse().map_err(|_| invalid())?;
        let to: u32 = to.trim().parse().map_err(|_| invalid())?;
        if from == 0 || from > to || to > total {
            return Err(invalid());
        }
        out.extend(from..=to);
    }
    if out.is_empty() {
        return Err(invalid());
    }
    Ok(out)
}

pub(crate) fn keep_pages(mut document: Document, ranges: &str) -> CmdResult<Document> {
    let total = u32::try_from(document.get_pages().len()).map_err(bad)?;
    let wanted = page_set(ranges, total)?;
    let drop: Vec<u32> = (1..=total).filter(|n| !wanted.contains(n)).collect();
    document.delete_pages(&drop);
    document.prune_objects();
    document.renumber_objects();
    Ok(document)
}

pub(crate) async fn save(app: &AppHandle, name: &str, mut document: Document) -> CmdResult<Option<String>> {
    let Some(path) = tools::pick_save(app, &tools::safe_name(name, "pdf"), "PDF", "pdf").await else { return Ok(None) };
    document.save(&path).map_err(|e| CmdError::new("io", e.to_string()))?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub async fn pdf_pages(file: String) -> CmdResult<usize> {
    Ok(decode(&[file])?.first().map_or(0, |d| d.get_pages().len()))
}

#[tauri::command]
pub async fn pdf_merge(app: AppHandle, files: Vec<String>) -> CmdResult<Option<String>> {
    if files.len() < 2 {
        return Err(CmdError::new("invalid_input", "choose at least two documents"));
    }
    let merged = merge(decode(&files)?)?;
    save(&app, "Birlestirilmis", merged).await
}

#[tauri::command]
pub async fn pdf_extract(app: AppHandle, file: String, ranges: String, name: String) -> CmdResult<Option<String>> {
    let document = decode(&[file])?.pop().ok_or_else(|| bad("empty"))?;
    let part = keep_pages(document, &ranges)?;
    save(&app, &format!("{name} sayfalar"), part).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    /// A document of blank pages whose width tells them apart.
    fn sample(widths: &[i64]) -> Document {
        let mut document = Document::with_version("1.5");
        let tree = document.new_object_id();
        let kids: Vec<Object> = widths
            .iter()
            .map(|w| Object::Reference(document.add_object(dictionary! { "Type" => "Page", "Parent" => tree, "MediaBox" => vec![0.into(), 0.into(), (*w).into(), 100.into()] })))
            .collect();
        let count = kids.len() as i64;
        document.objects.insert(tree, Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => count }));
        let catalog = document.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
        document.trailer.set("Root", catalog);
        document
    }

    fn widths(mut document: Document) -> Vec<i64> {
        let mut bytes = Vec::new();
        document.save_to(&mut bytes).unwrap();
        let again = Document::load_mem(&bytes).unwrap();
        again
            .get_pages()
            .into_values()
            .map(|id| again.get_dictionary(id).unwrap().get(b"MediaBox").unwrap().as_array().unwrap()[2].as_i64().unwrap())
            .collect()
    }

    #[test]
    fn joins_documents_in_order() {
        let merged = merge(vec![sample(&[10, 20]), sample(&[30])]).unwrap();
        assert_eq!(widths(merged), [10, 20, 30]);
    }

    #[test]
    fn takes_the_asked_pages_out() {
        assert_eq!(widths(keep_pages(sample(&[10, 20, 30, 40]), "2-3, 4").unwrap()), [20, 30, 40]);
        for wrong in ["", "0", "5", "3-2", "a"] {
            assert!(keep_pages(sample(&[10, 20, 30, 40]), wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn refuses_what_is_not_a_document() {
        assert!(decode(&["bm90IGEgcGRm".to_string()]).is_err());
    }
}
