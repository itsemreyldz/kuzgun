// The installers show our own pictures, in the only form they accept: uncompressed
// 24-bit BMP at their exact sizes. A wrong size is stretched, not refused: the NSIS pages show ours at half its
// size (at 100 %) with the setup's own font, so it stays sharp on a denser screen.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const shell = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'desktop-client', 'src-tauri');
const { bundle } = JSON.parse(readFileSync(join(shell, 'tauri.conf.json'), 'utf8'));
const { nsis, wix } = bundle.windows;

for (const [name, path, width, height] of [
  ['NSIS header', nsis.headerImage, 350, 132],
  ['NSIS sidebar', nsis.sidebarImage, 382, 722],
  ['WiX banner', wix.bannerPath, 493, 58],
  ['WiX dialog', wix.dialogImagePath, 493, 312],
]) {
  test(`the ${name} picture is a 24-bit BMP of ${width}×${height}`, () => {
    assert.ok(path, 'not set in tauri.conf.json');
    const file = readFileSync(join(shell, path));
    assert.equal(file.toString('latin1', 0, 2), 'BM');
    assert.equal(file.readInt32LE(18), width);
    assert.equal(file.readInt32LE(22), height);
    assert.equal(file.readUInt16LE(28), 24);
    assert.equal(file.readUInt32LE(30), 0, 'compressed');
  });
}
