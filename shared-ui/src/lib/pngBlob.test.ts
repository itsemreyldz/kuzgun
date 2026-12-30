import { expect, it } from 'vitest';
import { pngBlob } from './cover';

it('gives back every byte a picture was sent with', async () => {
  const bytes = Array.from({ length: 256 }, (_, i) => i);
  const blob = pngBlob(btoa(String.fromCharCode(...bytes)));
  expect(blob.type).toBe('image/png');
  const read = await new Promise<ArrayBuffer>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });
  expect([...new Uint8Array(read)]).toEqual(bytes);
});
