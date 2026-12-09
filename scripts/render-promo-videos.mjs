// Records KUZGUN's real window and cuts the four promo videos (see scripts/promo/).
//
//   node scripts/render-promo-videos.mjs            record what is missing, then cut all four
//   node scripts/render-promo-videos.mjs --retake   record every scene again
//   node scripts/render-promo-videos.mjs --cut      only cut, from the clips already recorded
//   node scripts/render-promo-videos.mjs --only unlock,agent   record just these scenes
//
// Needs: a test build (`cd e2e && npm run build:app`), FFmpeg with `gfxcapture` (Windows).
// The clips are recorded from a throwaway copy of the app with an empty vault and a small demo site
// on this computer; no real account, site or personal file ever appears. Raw clips stay in
// e2e/run/promo-clips (ignored by git); only the four finished videos are kept.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startStandalone } from '../e2e/test/standalone.mjs';
import { startSite as startModelSite } from '../e2e/test/server.mjs';
import { driver, PASSWORD } from './promo/driver.mjs';
import { place, record, windowOf } from './promo/capture.mjs';
import { scenes } from './promo/scenes.mjs';
import { startDemoSite } from './promo/site.mjs';
import { cutAll } from './promo/cut.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RAW = join(root, 'e2e', 'run', 'promo-clips');
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const only = args.find((a) => a === '--only') ? args[args.indexOf('--only') + 1].split(',') : null;

mkdirSync(RAW, { recursive: true });
const manifestFile = join(RAW, 'clips.json');
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : {};

/** The order matters: each scene leaves the app where the next one starts. */
const ORDER = ['unlock', 'browse', 'shield', 'xray', 'split', 'palette', 'canvas', 'agent', 'fingerprint', 'health', 'theme'];

async function takeAll() {
  const wanted = ORDER.filter((name) => (only ? only.includes(name) : flag('retake') || !manifest[name]));
  if (!wanted.length) return;
  console.log(`recording: ${wanted.join(', ')}`);

  const site = await startDemoSite();
  const model = await startModelSite();
  const app = await startStandalone(PASSWORD, { name: 'promo' });
  try {
    await app.restart();
    const { data } = { data: await app.call('vault_snapshot') };
    await app.call('local_config_set', { config: { ...(data.local ?? data), ai_endpoint: model.url, ai_model: '' } });
    const hwnd = windowOf(app.pids()[0]);
    const size = place(hwnd, 1616, 909);
    console.log(`window ${size.width}x${size.height}`);
    const d = driver(app);
    await d.sleep(1500);

    // Scenes that depend on earlier ones still run (unrecorded) so the app is in the right state.
    const last = Math.max(...wanted.map((n) => ORDER.indexOf(n)));
    for (const name of ORDER.slice(0, last + 1)) {
      const show = wanted.includes(name);
      const file = join(RAW, `${name}.mkv`);
      const rec = show ? record(hwnd, file, { nudge: () => d.nudge() }) : null;
      const started = Date.now();
      if (rec) {
        for (let i = 0; i < 4; i++) {
          await d.nudge();
          await d.sleep(150);
        }
      }
      try {
        console.log('  scene', name);
        await scenes[name](d, { site, model });
        console.log('  scene done', name);
      } finally {
        if (rec) { console.log('  stopping'); await rec.stop(); }
      }
      if (show) {
        manifest[name] = { seconds: Math.round((Date.now() - started) / 100) / 10 };
        writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
        console.log(`  ${name}: ${manifest[name].seconds}s`);
      }
      await d.sleep(600);
    }
  } finally {
    app.stop();
    site.close();
    model.close();
  }
}

if (!flag('cut')) await takeAll();
if (!only) await cutAll({ root, raw: RAW });
