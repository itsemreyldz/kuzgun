// Shrink a picture to a bookmark card's cover (240×150), kept inside the vault.

const WIDTH = 240;
const HEIGHT = 150;

/** Decoded here: the interface may not `fetch` anything, not even a `data:` address. */
export const pngBlob = (base64: string): Blob => new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' });

/** `source` is a file the user chose or a screenshot. */
export async function toCover(source: Blob): Promise<string> {
  const picture = await createImageBitmap(source);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no drawing surface');
  // Fill the card and keep the top of the page.
  const scale = Math.max(WIDTH / picture.width, HEIGHT / picture.height);
  context.drawImage(picture, (WIDTH - picture.width * scale) / 2, 0, picture.width * scale, picture.height * scale);
  picture.close();
  return canvas.toDataURL('image/jpeg', 0.7);
}
