// Small helpers for files handled entirely on this computer.

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export const sizeText = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

export const stem = (name: string) => name.replace(/\.[^.]+$/, '');

/** The size a picture gets when no side may exceed `max` (0: keep). */
export function fit(width: number, height: number, max: number): [number, number] {
  const scale = max > 0 ? Math.min(1, max / Math.max(width, height)) : 1;
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

/** Redraw a picture in another format. Drawing drops every piece of metadata. */
export async function convertImage(file: Blob, type: string, quality: number, max: number): Promise<{ data: string; bytes: number }> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = fit(bitmap.width, bitmap.height, max);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('drawing is not available');
  // JPEG has no transparency: paint it on white rather than black.
  if (type === 'image/jpeg') {
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const data = canvas.toDataURL(type, quality).split(',')[1] ?? '';
  return { data, bytes: Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0) };
}
