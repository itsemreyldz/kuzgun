// Makes the files of the site out of the pictures of e2e/scripts/site-shots.mjs:  node website/tools/pictures.mjs <folder>
// WebP in the widths the pages ask for, without metadata. Needs FFmpeg.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GALLERY } from './home.mjs';

const from = process.argv[2];
const to = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'shots');
const LOOKS = { light: ['porcelain', 'glacier', 'lavender', 'champagne', 'rose_quartz'], dark: ['graphite', 'midnight', 'ocean', 'forest', 'obsidian', 'titanium'] };
// One language and look at a time: node website/tools/pictures.mjs <folder> tr light
const [, , , onlyLang, onlyLook] = process.argv;
for (const lang of onlyLang ? [onlyLang] : ['tr', 'en']) {
  for (const look of onlyLook ? [onlyLook] : ['light', 'dark']) {
    const wanted = { hero: [960, 1600, 2400], split: [960, 1600], shield: [960, 1600], lock: [960, 1600], 'update-ready': [960, 1600], player: [960, 1600] };
    for (const name of GALLERY) wanted[name] = [960, 1600];
    for (const name of LOOKS[look]) wanted[`look-${name}`] = [1600];
    for (const name of ['snow', 'rain', 'sakura', 'aurora']) wanted[`scene-${name}`] = [1600];
    const out = join(to, `${lang}-${look}`);
    mkdirSync(out, { recursive: true });
    for (const [name, widths] of Object.entries(wanted)) {
      const source = join(from, `${lang}-${look}`, `${name}.png`);
      if (!existsSync(source)) throw new Error(`missing ${source}`);
      for (const w of widths) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, '-vf', `scale=${w}:-2:flags=lanczos`, '-c:v', 'libwebp', '-quality', w > 1600 ? '80' : '84', '-compression_level', '6', '-preset', 'text', '-map_metadata', '-1', '-frames:v', '1', join(out, `${name}-${w}.webp`)]);
    }
  }
}
