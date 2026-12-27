// How evenly the interface draws while something moves, and how long an input takes to be seen.
// A developer tool, not a test: node scripts/measure-frames.mjs <optimised e2e exe> [rounds]
// Prints JSON lines. "seen" ends at the second frame after the click, so the change has been painted by then.
// Windows may ask for less motion; the page under test is told the opposite, or there would be nothing to measure.
import { sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const [program, rounds = '15'] = process.argv.slice(2);
const app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'frames', port: 0, program });
const at = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const round = (n) => Math.round(n * 10) / 10;

const ready = async () => {
  await app.waitFor('#address-bar');
  await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await app.evaluate(`window.__watch = (act, ms) => new Promise((done) => {
    const gaps = []; let last = 0; let seen = null; let frames = 0;
    requestAnimationFrame((first) => {
      last = first; const began = performance.now(); act();
      const tick = (now) => {
        gaps.push(now - last); last = now;
        if (++frames === 2) seen = performance.now() - began;
        if (now - first < ms) requestAnimationFrame(tick); else done({ gaps, seen });
      };
      requestAnimationFrame(tick);
    });
  }); 0`);
};

/** Runs `open` and `close` in turn and keeps the frames of both. */
async function study(name, { open, close, ms = 420, times = Number(rounds) }) {
  const gaps = [];
  const seen = [];
  for (let n = 0; n < times; n++) {
    for (const act of close === undefined ? [open] : [open, close]) {
      const r = await app.evaluate(`window.__watch(() => { ${act.replaceAll('$n', n)} }, ${ms})`);
      gaps.push(...r.gaps);
      if (act === open) seen.push(r.seen);
      await sleep(120);
    }
  }
  const budget = at(gaps, 0.5);
  return { name, frames: gaps.length, median: round(budget), p95: round(at(gaps, 0.95)), p99: round(at(gaps, 0.99)), worst: round(Math.max(...gaps)), late: gaps.filter((g) => g > budget * 1.5).length, seenMedian: round(at(seen, 0.5)), seenP95: round(at(seen, 0.95)) };
}

const click = (selector) => `document.querySelector(${JSON.stringify(selector)}).click();`;
const shut = `document.querySelector('aside [aria-label="Kapat"], aside [aria-label="Paneli kapat"]').click();`;

async function all(setting) {
  const print = (row) => console.log(JSON.stringify({ setting, ...row }));
  print(await study('nothing moves', { open: '' }));
  // By its key: which buttons the toolbar holds differs between versions.
  print(await study('side panel', { open: `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', code: 'KeyB', ctrlKey: true, bubbles: true, cancelable: true }));`, close: shut }));
  print(await study('new tab', { open: click('[aria-label="Yeni sekme"]:not([role="tab"])') }));
  print(await study('tab switch', { open: `const t = document.querySelectorAll('[role=tab][data-tab]'); t[$n % (t.length - 1)].click();`, ms: 260 }));
  print(await study('tab close', { open: `const t = document.querySelectorAll('[role=tab][data-tab]'); if (t.length > 1) t[t.length - 1].parentElement.querySelector('button[aria-label$="sekmesini kapat"]').click();` }));
  await app.click('#address-bar');
  print(await study('typing in the address bar', { open: `document.execCommand('insertText', false, 'abcdefghijklmnopqrst'[$n]);`, ms: 160 }));
  await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
}

try {
  await app.restart();
  const save = async (change) => {
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_theme', { theme: change(data.theme) });
    await app.restart();
    await ready();
  };
  await ready();
  const refresh = await app.evaluate('new Promise((d) => { let n = 0; const t = performance.now(); const f = () => (++n < 120 ? requestAnimationFrame(f) : d(n * 1000 / (performance.now() - t))); requestAnimationFrame(f); })');
  console.log(JSON.stringify({ refreshHz: round(refresh) }));
  await save((t) => ({ ...t, motion: 'balanced', wallpaper: { ...t.wallpaper, id: '' } }));
  await all('balanced, no wallpaper');
  await save((t) => ({ ...t, motion: 'expressive', wallpaper: { ...t.wallpaper, id: 'lykia' } }));
  await all('expressive, wallpaper');
  await save((t) => ({ ...t, motion: 'off', wallpaper: { ...t.wallpaper, id: '' } }));
  await all('off, no wallpaper');
  // The settings page: long and full of controls.
  await save((t) => ({ ...t, motion: 'balanced' }));
  await app.click('#address-bar');
  await app.evaluate("document.execCommand('insertText', false, 'kuzgun://settings')");
  await app.enter();
  const there = await until('settings', () => app.evaluate(`!!document.querySelector('[data-testid=settings]')`), { timeout: 4000 }).catch(() => false);
  if (there) {
    const scroller = `[...document.querySelectorAll('[data-testid=settings], [data-testid=settings] *')].find((e) => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY))`;
    console.log(JSON.stringify({ setting: 'balanced', ...(await study('settings scroll', { open: `const s = ${scroller}; let n = 0; const f = () => { s.scrollTop += 24; if (++n < 24) requestAnimationFrame(f); }; f();` })) }));
  }
} finally {
  app.stop();
}
