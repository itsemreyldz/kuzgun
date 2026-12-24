import { useEffect, useState } from 'react';
import { bridge } from './bridge';
import { hueOf, luminance } from './color';
import { fit, toBase64 } from './files';

/** Wide enough for a large screen; more would only cost memory. */
const MAX_SIDE = 2560;
export const MAX_SOURCE_BYTES = 60 * 1024 * 1024;

/** The one decrypted picture, kept while the vault is open so that a new tab shows it at once. */
let held: { id: string; url: Promise<string> } | null = null;

function urlOf(id: string): Promise<string> {
  if (held?.id === id) return held.url;
  forgetOwnPicture();
  const url = bridge.wallpaperRead().then((bytes) => URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
  const mine = { id, url };
  held = mine;
  // A failed read is tried again the next time the page opens.
  url.catch(() => held === mine && (held = null));
  return url;
}

/** On lock and in Ghost Mode the picture leaves memory. */
export function forgetOwnPicture(): void {
  const old = held;
  held = null;
  old?.url.then((url) => URL.revokeObjectURL(url)).catch(() => {});
}

export function useOwnPicture(id: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    setUrl(null);
    if (id) urlOf(id).then((u) => here && setUrl(u)).catch(() => {});
    return () => void (here = false);
  }, [id]);
  return url;
}

/** Redraw a chosen file at screen size, which drops its metadata, and measure its tone. */
export async function preparePicture(file: Blob): Promise<{ data: string; hue: number | null; light: number }> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('drawing is not available');
  [canvas.width, canvas.height] = fit(bitmap.width, bitmap.height, MAX_SIDE);
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
  if (!blob) throw new Error('the picture could not be written');
  const small = document.createElement('canvas');
  [small.width, small.height] = [TONE_W, TONE_H];
  const reader = small.getContext('2d', { willReadFrequently: true });
  if (!reader) throw new Error('drawing is not available');
  reader.drawImage(canvas, 0, 0, TONE_W, TONE_H);
  return { data: await toBase64(blob), ...toneOf(reader.getImageData(0, 0, TONE_W, TONE_H).data) };
}

export const TONE_W = 20;
export const TONE_H = 12;

/** Hue of the whole picture (null when it is grey) and lightness of the part behind the logo, in percent. */
export function toneOf(pixels: Uint8ClampedArray): { hue: number | null; light: number } {
  const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const votes = new Array<number>(12).fill(0);
  let light = 0;
  let seen = 0;
  for (let i = 0; i < TONE_W * TONE_H; i++) {
    const [r = 0, g = 0, b = 0] = pixels.subarray(i * 4, i * 4 + 3);
    const colour = hex(r, g, b);
    const hue = hueOf(colour);
    // Strong colours count for more than a tinted grey.
    if (hue !== null) votes[Math.floor(hue / 30) % 12]! += Math.max(r, g, b) - Math.min(r, g, b);
    const [x, y] = [i % TONE_W, Math.floor(i / TONE_W)];
    if (x >= 8 && x < 12 && y >= 2 && y < 5) {
      light += luminance(colour);
      seen++;
    }
  }
  const most = Math.max(...votes);
  // Twelve steps of the colour circle are fine enough for a palette.
  return { hue: most > TONE_W * TONE_H * 6 ? votes.indexOf(most) * 30 + 15 : null, light: Math.round((light / seen) * 100) };
}
