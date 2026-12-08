//! "Alanı oku" (Alt+S): text recognition with the OCR engine built into Windows
//! (`Windows.Media.Ocr`). The picture is of the current page only, stays in RAM
//! and never leaves the device.

use serde::Deserialize;

/// Selected box as fractions (0–1) of the captured picture.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Region {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Small selections are enlarged before recognition: screen text is tiny for OCR.
const SMALL_SIDE: u32 = 900;

/// `(scale, x, y, width, height)` in pixels of the scaled picture.
pub fn crop(region: Region, width: u32, height: u32, max_side: u32) -> Option<(f64, u32, u32, u32, u32)> {
    let Region { x, y, w, h } = region;
    if ![x, y, w, h].iter().all(|v| v.is_finite()) || width == 0 || height == 0 {
        return None;
    }
    let (left, top) = (x.clamp(0.0, 1.0), y.clamp(0.0, 1.0));
    let (right, bottom) = ((x + w).clamp(0.0, 1.0), (y + h).clamp(0.0, 1.0));
    let box_w = (right - left) * f64::from(width);
    let box_h = (bottom - top) * f64::from(height);
    if box_w < 4.0 || box_h < 4.0 {
        return None;
    }
    let longest = box_w.max(box_h);
    let mut scale = if longest < f64::from(SMALL_SIDE) { 2.0 } else { 1.0 };
    scale = f64::min(scale, f64::from(max_side) / longest);
    // Rounded, not floored: 0.6 - 0.5 is slightly less than 0.1.
    let px = |v: f64| (v * scale).round() as u32;
    Some((
        scale,
        px(left * f64::from(width)),
        px(top * f64::from(height)),
        px(box_w).max(1),
        px(box_h).max(1),
    ))
}

/// Lines of words with their boxes, as fractions of the selected part.
pub type Lines = Vec<(String, Vec<core_vault::redact::Word>)>;

#[cfg(windows)]
pub fn read_text(png: &[u8], region: Region) -> Result<String, String> {
    Ok(recognise(png, region)?.into_iter().map(|(text, _)| text).collect::<Vec<_>>().join("
"))
}

#[cfg(windows)]
pub fn recognise(png: &[u8], region: Region) -> Result<Lines, String> {
    use windows::{
        Graphics::Imaging::{
            BitmapAlphaMode, BitmapBounds, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform,
            ColorManagementMode, ExifOrientationMode,
        },
        Media::Ocr::OcrEngine,
        Storage::Streams::{DataWriter, InMemoryRandomAccessStream},
    };

    let run = || -> windows_core::Result<Option<Result<Lines, String>>> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(png)?;
        writer.StoreAsync()?.join()?;
        writer.DetachStream()?;
        stream.Seek(0)?;

        let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
        let (width, height) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
        let Some((scale, x, y, w, h)) = crop(region, width, height, OcrEngine::MaxImageDimension()?) else {
            return Ok(Some(Err("selection too small".into())));
        };
        let scaled = |v: u32| (f64::from(v) * scale).round() as u32;
        let transform = BitmapTransform::new()?;
        transform.SetInterpolationMode(BitmapInterpolationMode::Fant)?;
        transform.SetScaledWidth(scaled(width))?;
        transform.SetScaledHeight(scaled(height))?;
        transform.SetBounds(BitmapBounds {
            X: x,
            Y: y,
            Width: w.min(scaled(width).saturating_sub(x)).max(1),
            Height: h.min(scaled(height).saturating_sub(y)).max(1),
        })?;
        let bitmap = decoder
            .GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Premultiplied,
                &transform,
                ExifOrientationMode::IgnoreExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()?;
        // Fails when Windows has no OCR language installed.
        let Ok(engine) = OcrEngine::TryCreateFromUserProfileLanguages() else { return Ok(None) };
        let result = engine.RecognizeAsync(&bitmap)?.join()?;
        let (width, height) = (f64::from(bitmap.PixelWidth()?), f64::from(bitmap.PixelHeight()?));
        let mut lines = Vec::new();
        for line in result.Lines()? {
            let mut words = Vec::new();
            for word in line.Words()? {
                let at = word.BoundingRect()?;
                words.push(core_vault::redact::Word {
                    text: word.Text()?.to_string(),
                    x: f64::from(at.X) / width,
                    y: f64::from(at.Y) / height,
                    w: f64::from(at.Width) / width,
                    h: f64::from(at.Height) / height,
                });
            }
            lines.push((line.Text()?.to_string(), words));
        }
        Ok(Some(Ok(lines)))
    };
    match run() {
        Ok(Some(done)) => done,
        Ok(None) => Err("no_ocr_language".into()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(not(windows))]
pub fn read_text(_png: &[u8], _region: Region) -> Result<String, String> {
    Err("text recognition is only available on Windows".into())
}

#[cfg(not(windows))]
pub fn recognise(_png: &[u8], _region: Region) -> Result<Lines, String> {
    Err("text recognition is only available on Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(x: f64, y: f64, w: f64, h: f64) -> Region {
        Region { x, y, w, h }
    }

    #[test]
    fn small_selections_are_enlarged_and_big_ones_fit_the_engine() {
        assert_eq!(crop(r(0.5, 0.5, 0.25, 0.1), 1000, 800, 10_000), Some((2.0, 1000, 800, 500, 160)));
        assert_eq!(crop(r(0.0, 0.0, 1.0, 1.0), 1920, 1080, 10_000), Some((1.0, 0, 0, 1920, 1080)));
        let (scale, _, _, w, _) = crop(r(0.0, 0.0, 1.0, 1.0), 5000, 1000, 2600).unwrap();
        assert!(scale < 1.0 && w <= 2600);
    }

    #[test]
    fn selections_are_clamped_and_nonsense_is_refused() {
        assert_eq!(crop(r(-0.5, -0.5, 2.0, 2.0), 100, 100, 10_000), Some((2.0, 0, 0, 200, 200)));
        for bad in [r(0.0, 0.0, 0.0, 0.5), r(1.5, 0.0, 0.2, 0.2), r(f64::NAN, 0.0, 1.0, 1.0), r(0.5, 0.5, -0.2, 0.2)] {
            assert!(crop(bad, 1000, 1000, 10_000).is_none(), "{bad:?}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn garbage_is_an_error_not_a_crash() {
        assert!(read_text(b"not a picture", r(0.0, 0.0, 1.0, 1.0)).is_err());
    }
}
