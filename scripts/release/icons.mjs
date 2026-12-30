// The picture inside a finished Windows program or setup, compared with the approved one, byte for byte.
//   node scripts/release/icons.mjs <file.exe> […]     fails at the first file that carries another picture
// A package once went out right and an old picture still stood on the desktop: this says which of the two it is.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APPROVED = new URL('../../desktop-client/src-tauri/icons/icon.ico', import.meta.url);
const [RT_ICON, RT_GROUP_ICON] = [3, 14];

/** The pictures of an .ico file, in its order. */
export function imagesOf(ico) {
  return Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + i * 16;
    const at = ico.readUInt32LE(entry + 12);
    return { width: ico[entry] || 256, bytes: ico.subarray(at, at + ico.readUInt32LE(entry + 8)) };
  });
}

/** The pictures of the first icon group of a program: the one Windows shows for the file and its shortcuts. */
export function iconOf(exe) {
  const pe = exe.readUInt32LE(0x3c);
  assert.equal(exe.toString('latin1', pe, pe + 4), 'PE\0\0', 'a Windows program');
  const optional = pe + 24;
  const directories = optional + (exe.readUInt16LE(optional) === 0x20b ? 112 : 96);
  const sections = optional + exe.readUInt16LE(pe + 20);
  const root = exe.readUInt32LE(directories + 16);
  const offset = (rva) => {
    for (let i = 0; i < exe.readUInt16LE(pe + 6); i++) {
      const s = sections + i * 40;
      const start = exe.readUInt32LE(s + 12);
      if (rva >= start && rva < start + exe.readUInt32LE(s + 16)) return rva - start + exe.readUInt32LE(s + 20);
    }
    throw new Error('an address outside every section');
  };
  const base = offset(root);
  const entries = (at) => {
    const count = exe.readUInt16LE(at + 12) + exe.readUInt16LE(at + 14);
    return Array.from({ length: count }, (_, i) => ({ id: exe.readUInt32LE(at + 16 + i * 8), to: base + (exe.readUInt32LE(at + 20 + i * 8) & 0x7fffffff) }));
  };
  const under = (type) => {
    const found = entries(base).find((e) => e.id === type);
    return found ? entries(found.to) : [];
  };
  // Below the name stands the language; there is one of each.
  const data = (item) => {
    const leaf = entries(item.to)[0].to;
    const at = offset(exe.readUInt32LE(leaf));
    return exe.subarray(at, at + exe.readUInt32LE(leaf + 4));
  };
  const group = under(RT_GROUP_ICON)[0];
  assert.ok(group, 'the file carries an icon');
  const list = data(group);
  const pictures = new Map(under(RT_ICON).map((e) => [e.id, e]));
  return Array.from({ length: list.readUInt16LE(4) }, (_, i) => ({ width: list[6 + i * 14] || 256, bytes: data(pictures.get(list.readUInt16LE(6 + i * 14 + 12))) }));
}

/** Throws with the size that differs. */
export function same(found, approved) {
  const byWidth = (list) => [...list].sort((a, b) => a.width - b.width);
  assert.deepEqual(byWidth(found).map((p) => p.width), byWidth(approved).map((p) => p.width), 'the same sizes');
  byWidth(found).forEach((p, i) => assert.ok(p.bytes.equals(byWidth(approved)[i].bytes), `the approved picture at ${p.width} px`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const approved = imagesOf(readFileSync(fileURLToPath(APPROVED)));
  assert.ok(process.argv.length > 2, 'expected a program or a setup');
  for (const file of process.argv.slice(2)) {
    same(iconOf(readFileSync(file)), approved);
    console.log(`the approved icon, ${approved.length} sizes: ${basename(file)}`);
  }
}
