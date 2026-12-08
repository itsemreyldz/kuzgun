//! The document vault. A file is encrypted the moment it arrives and is only ever
//! decrypted into memory: viewing writes nothing to disk. A copy is written only
//! when the user chooses where.

use crate::{now_ms, tools, AppState, CmdError, CmdResult};
use base64::Engine;
use core_vault::{
    blobs::{self, BlobRef},
    records::{self, DocumentMeta},
};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, State};
use zeroize::Zeroizing;

/// Wide enough to read a scan on a large screen.
const PAGE_WIDTH: u32 = 1400;

fn base64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

/// The blobs live beside the open vault, so each vault only ever sees its own.
fn dir(state: &AppState) -> CmdResult<PathBuf> {
    state.with_vault(|v| Ok(v.dir().join("blobs")))
}

fn stored(state: &AppState, id: &str) -> CmdResult<(String, String, BlobRef, PathBuf)> {
    state.with_vault(|v| {
        let document = records::document(v.data(), id)?;
        Ok((document.name.clone(), document.mime.clone(), document.blob.clone(), v.dir().join("blobs")))
    })
}

#[tauri::command]
pub async fn documents_list(state: State<'_, AppState>) -> CmdResult<Vec<DocumentMeta>> {
    state.with_vault(|v| Ok(records::list_documents(v.data())))
}

#[tauri::command]
pub async fn documents_add(state: State<'_, AppState>, name: String, mime: String, data: String) -> CmdResult<String> {
    if data.len() > blobs::MAX_BLOB_BYTES / 3 * 4 + 4 {
        return Err(CmdError::new("invalid_input", "the file is too large"));
    }
    let bytes = Zeroizing::new(base64().decode(data).map_err(CmdError::internal)?);
    let dir = dir(&state)?;
    let blob = blobs::seal(&dir, &bytes)?;
    let id = blob.id.clone();
    let size = bytes.len() as u64;
    // A file the vault does not know about would stay on disk for ever.
    state.edit(|d| records::add_document(d, &name, &mime, size, blob, now_ms())).inspect_err(|_| blobs::remove(&dir, &id))?;
    Ok(id)
}

#[derive(Serialize)]
pub struct Opened {
    name: String,
    mime: String,
    /// The file itself, or one page of a PDF drawn as a picture.
    data: String,
    /// Number of pages of a PDF; 0 for anything else.
    pages: u32,
}

#[tauri::command]
pub async fn documents_open(state: State<'_, AppState>, id: String, page: u32) -> CmdResult<Opened> {
    let (name, mime, blob, dir) = stored(&state, &id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = blobs::open(&dir, &blob)?;
        if bytes.starts_with(b"%PDF-") {
            let (png, pages, _) = render_page(&bytes, page).map_err(|_| CmdError::new("bad_pdf", "the document cannot be drawn"))?;
            return Ok(Opened { name, mime: "image/png".into(), data: base64().encode(png), pages });
        }
        Ok(Opened { name, mime, data: base64().encode(bytes.as_slice()), pages: 0 })
    })
    .await
    .map_err(CmdError::internal)?
}

/// "Kopyasını kaydet": the only way a readable copy reaches the disk.
#[tauri::command]
pub async fn documents_export(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<Option<String>> {
    let (name, _, blob, dir) = stored(&state, &id)?;
    let extension = name.rsplit_once('.').map_or("bin", |(_, e)| e).to_ascii_lowercase();
    let suggested = tools::safe_name(name.rsplit_once('.').map_or(name.as_str(), |(stem, _)| stem), &extension);
    let Some(path) = tools::pick_save(&app, &suggested, core_vault::lang::tr("Dosya"), &extension).await else { return Ok(None) };
    std::fs::write(&path, blobs::open(&dir, &blob)?.as_slice()).map_err(CmdError::internal)?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub async fn documents_remove(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let dir = dir(&state)?;
    state.edit(|d| {
        records::remove_document(d, &id);
        Ok(())
    })?;
    blobs::remove(&dir, &id);
    Ok(())
}

/// Draw one page with the PDF engine of Windows, entirely in memory.
#[cfg(windows)]
pub(crate) fn render_page(pdf: &[u8], index: u32) -> windows_core::Result<(Vec<u8>, u32, (f64, f64))> {
    use windows::{
        Data::Pdf::{PdfDocument, PdfPageRenderOptions},
        Storage::Streams::{DataReader, DataWriter, InMemoryRandomAccessStream},
    };
    let input = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&input)?;
    writer.WriteBytes(pdf)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    input.Seek(0)?;

    let document = PdfDocument::LoadFromStreamAsync(&input)?.join()?;
    let pages = document.PageCount()?;
    let page = document.GetPage(index.min(pages.saturating_sub(1)))?;
    // The size Windows reports is in 1/96 inch; PDF points are 1/72.
    let size = page.Size()?;
    let points = (f64::from(size.Width) * 0.75, f64::from(size.Height) * 0.75);
    let output = InMemoryRandomAccessStream::new()?;
    let options = PdfPageRenderOptions::new()?;
    options.SetDestinationWidth(PAGE_WIDTH)?;
    page.RenderWithOptionsToStreamAsync(&output, &options)?.join()?;

    let size = u32::try_from(output.Size()?).unwrap_or(0);
    let reader = DataReader::CreateDataReader(&output.GetInputStreamAt(0)?)?;
    reader.LoadAsync(size)?.join()?;
    let mut png = vec![0; size as usize];
    reader.ReadBytes(&mut png)?;
    Ok((png, pages, points))
}

#[cfg(not(windows))]
pub(crate) fn render_page(_pdf: &[u8], _index: u32) -> Result<(Vec<u8>, u32, (f64, f64)), ()> {
    Err(())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use lopdf::{dictionary, Document, Object, Stream};

    fn two_pages() -> Vec<u8> {
        let mut document = Document::with_version("1.5");
        let tree = document.new_object_id();
        let kids: Vec<Object> = (0..2)
            .map(|_| {
                let content = document.add_object(Stream::new(dictionary! {}, b"0 0 50 50 re f".to_vec()));
                document
                    .add_object(dictionary! {
                        "Type" => "Page",
                        "Parent" => tree,
                        "MediaBox" => vec![0.into(), 0.into(), 200.into(), 100.into()],
                        "Contents" => content,
                    })
                    .into()
            })
            .collect();
        document.objects.insert(tree, dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => 2 }.into());
        let catalog = document.add_object(dictionary! { "Type" => "Catalog", "Pages" => tree });
        document.trailer.set("Root", catalog);
        let mut out = Vec::new();
        document.save_to(&mut out).unwrap();
        out
    }

    #[test]
    fn draws_a_page_in_memory() {
        let (png, pages, (width, height)) = render_page(&two_pages(), 1).unwrap();
        assert_eq!((pages, width.round(), height.round()), (2, 200.0, 100.0));
        assert!(png.starts_with(b"\x89PNG"));
        // 200 x 100 points drawn at the fixed width.
        assert_eq!(u32::from_be_bytes(png[16..20].try_into().unwrap()), PAGE_WIDTH);
        assert_eq!(u32::from_be_bytes(png[20..24].try_into().unwrap()), PAGE_WIDTH / 2);
        assert!(render_page(b"%PDF-1.7 broken", 0).is_err());
    }
}
