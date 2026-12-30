import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { iconOf, imagesOf, same } from '../release/icons.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const approved = imagesOf(readFileSync(root + 'desktop-client/src-tauri/icons/icon.ico'));

/** The smallest program that carries these pictures: one section with nothing but resources. */
function program(pictures) {
  const RVA = 0x1000;
  const START = 0x200;
  const directory = (list) => {
    const head = Buffer.alloc(16 + list.length * 8);
    head.writeUInt16LE(list.length, 14);
    list.forEach(([id, to, folder], i) => (head.writeUInt32LE(id, 16 + i * 8), head.writeUInt32LE(folder ? (to | 0x80000000) >>> 0 : to, 20 + i * 8)));
    return head;
  };
  const group = Buffer.alloc(6 + pictures.length * 14);
  group.writeUInt16LE(1, 2);
  group.writeUInt16LE(pictures.length, 4);
  pictures.forEach((p, i) => ((group[6 + i * 14] = p.width), group.writeUInt16LE(i + 1, 6 + i * 14 + 12)));
  const leaves = [...pictures.map((p) => p.bytes), group];
  const [top, icons] = [32, 16 + pictures.length * 8];
  const groups = top + icons;
  const languages = groups + 24;
  const entries = languages + leaves.length * 24;
  let data = entries + leaves.length * 16;
  const parts = [
    directory([[3, top, true], [14, groups, true]]),
    directory(pictures.map((_, i) => [i + 1, languages + i * 24, true])),
    directory([[1, languages + pictures.length * 24, true]]),
    ...leaves.map((_, i) => directory([[1033, entries + i * 16, false]])),
    ...leaves.map((b) => {
      const e = Buffer.alloc(16);
      e.writeUInt32LE(RVA + data, 0);
      e.writeUInt32LE(b.length, 4);
      data += b.length;
      return e;
    }),
    ...leaves,
  ];
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(START);
  head.writeUInt32LE(0x40, 0x3c);
  head.write('PE\0\0', 0x40, 'latin1');
  head.writeUInt16LE(1, 0x46);
  head.writeUInt16LE(240, 0x54);
  head.writeUInt16LE(0x20b, 0x58);
  head.writeUInt32LE(RVA, 0x58 + 112 + 16);
  const section = 0x58 + 240;
  head.writeUInt32LE(RVA, section + 12);
  head.writeUInt32LE(body.length, section + 16);
  head.writeUInt32LE(START, section + 20);
  return Buffer.concat([head, body]);
}

test('a program with the approved picture passes, in any order of sizes', () => {
  same(iconOf(program(approved)), approved);
  same(iconOf(program([...approved].reverse())), approved);
});

test('one point of one size, or a size that is missing, stops the release', () => {
  const other = approved.map((p, i) => (i === 5 ? { ...p, bytes: Buffer.from(p.bytes).fill(1, 100, 101) } : p));
  assert.throws(() => same(iconOf(program(other)), approved), /48 px/);
  assert.throws(() => same(iconOf(program(approved.slice(1))), approved), /same sizes/);
  assert.throws(() => iconOf(Buffer.alloc(256)), /Windows program/);
});
