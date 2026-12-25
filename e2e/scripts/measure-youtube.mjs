// How long YouTube takes in the real window. A developer tool: it prints and writes numbers, it asserts nothing.
//   node scripts/measure-youtube.mjs <out.jsonl> <pairs> <name=program[:shield=off]> <name=program[:shield=off]>
// Every pair opens both copies one after the other, in turn AB, BA, AB…, each with a new synthetic vault and profile:
//   cold  the first visit of a new profile;   warm  the same profile after KUZGUN was closed and opened again.
// Three moments are told apart by the page's own clock. The first two count from the press of Enter, since a first visit
// makes YouTube load its page a second time; `documents` says how many there were.
//   search  the search box is there, enabled and on top;   content  the first thing of the page itself is drawn;
//   frame   from the click on a video to its first drawn picture that is not an advert's.
// Times of the engine are read once, at the end; no profiler, trace or network recording is on.
import { appendFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const [out, pairs, ...sides] = process.argv.slice(2);
if (!out || !Number(pairs) || sides.length !== 2) throw new Error('see the head of this file');
const QUERY = 'big buck bunny 4k 60fps';
const PLAY_MS = 6000;
const [A, B] = sides.map((s) => {
  const [, name, program, off] = /^(\w[\w.-]*)=(.*?)(:shield=off)?$/.exec(s);
  return { name, program, shield: !off };
});
writeFileSync(out, '', { flag: 'wx' });

/** Watches from inside the page with its own frames; put in once, as early as the page answers. */
const WATCH = `(() => {
  if (window.__m) return true;
  const m = (window.__m = {}); const now = () => performance.timeOrigin + performance.now();
  const seen = (e) => { const r = e?.getBoundingClientRect(); return !!r && r.width > 40 && r.height > 10 && r.top < innerHeight && r.bottom > 0; };
  const look = () => {
    if (!m.search) { const e = document.querySelector('input[name="search_query"], input#search'); if (seen(e) && !e.disabled) { const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (top && (top === e || e.contains(top) || top.contains(e))) m.search = now(); } }
    if (!m.content && [...document.querySelectorAll('ytd-rich-item-renderer img[src], ytd-feed-nudge-renderer, ytd-video-renderer img[src]')].some((e) => seen(e) && (e.tagName !== 'IMG' || (e.complete && e.naturalWidth > 1)))) m.content = now();
    if (!m.search || !m.content) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  return true;
})()`;
const TIMES = `(() => { const n = performance.getEntriesByType('navigation')[0]; const p = performance.getEntriesByName('first-contentful-paint')[0];
  return { ...window.__m, consent: /consent\\./.test(location.hostname), dns: n.domainLookupEnd - n.domainLookupStart, connect: n.connectEnd - n.connectStart, ttfb: n.responseStart, html: n.responseEnd, dcl: n.domContentLoadedEventEnd, fcp: p?.startTime ?? null, requests: performance.getEntriesByType('resource').length }; })()`;
const LCP = `new Promise((r) => { let v = null; new PerformanceObserver((l) => { v = l.getEntries().at(-1).startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); setTimeout(() => r(v), 150); })`;
/** Click the first ordinary result and wait for its picture. An advert's pictures are counted apart. */
const FILM = `(() => {
  const link = [...document.querySelectorAll('ytd-video-renderer a#thumbnail[href^="/watch"], ytd-video-renderer a[href^="/watch"]')].find((a) => a.getBoundingClientRect().height > 20);
  if (!link) return false;
  const f = (window.__f = { at: performance.now() });
  const bound = new WeakSet();
  const look = () => {
    const v = document.querySelector('#movie_player video, .html5-main-video');
    if (v && location.pathname === '/watch' && !bound.has(v)) {
      bound.add(v);
      f.element ??= performance.now() - f.at;
      const drawn = () => {
        if (document.querySelector('#movie_player')?.classList.contains('ad-showing')) { f.ad ??= performance.now() - f.at; v.requestVideoFrameCallback(drawn); return; }
        f.frame ??= performance.now() - f.at;
      };
      v.requestVideoFrameCallback(drawn);
      v.addEventListener('waiting', () => f.frame && (f.stalls = (f.stalls ?? 0) + 1));
    }
    if (!f.frame) requestAnimationFrame(look);
  };
  link.click();
  requestAnimationFrame(look);
  return true;
})()`;
const QUALITY = `(() => { const v = document.querySelector('#movie_player video'); const q = v.getVideoPlaybackQuality(); return { w: v.videoWidth, h: v.videoHeight, total: q.totalVideoFrames, dropped: q.droppedVideoFrames, t: v.currentTime, paused: v.paused }; })()`;

let port = 9420;
async function visit(app, side, phase, pair) {
  const id = () => app.evaluate(`document.querySelector('[role="tab"][data-tab][aria-selected="true"]').dataset.tab`);
  const read = async (script) => app.call('e2e_pane_read', { id: await id(), script });
  // A promise is not awaited by the engine's script call: its value is left on the window and fetched.
  const wait = async (script) => { await read(`(window.__w = undefined, Promise.resolve(${script}).then((v) => { window.__w = { v }; }), true)`); return (await until('a value', () => read('window.__w'), { interval: 60 })).v; };
  const go = async (url) => {
    await app.type('#address-bar', url);
    const pressed = Date.now();
    await app.enter();
    await until('the page to answer', async () => (await read('location.hostname').catch(() => '')).includes('youtube.com') && read(WATCH), { timeout: 30000, interval: 20 });
    return pressed;
  };
  const row = { pair, side: side.name, shield: side.shield, phase, program: basename(side.program) };
  const pressed = await go('https://www.youtube.com/');
  const origins = new Set();
  await until('the page', async () => { origins.add(await read('performance.timeOrigin')); await read(WATCH); return read('!!(window.__m?.search && window.__m?.content)'); }, { timeout: 30000, interval: 30 }).catch(() => { row.incomplete = true; });
  Object.assign(row, await read(TIMES), { documents: origins.size, start: (await read('performance.timeOrigin')) - pressed, lcp: await wait(LCP) });
  for (const name of ['search', 'content']) if (row[name]) row[name] -= pressed;
  row.lcp += row.start;
  // Not one of the measured moments: a list that does not come is noted and asked for once more.
  const listed = () => until('a result', () => read(`location.pathname === '/results' && !!document.querySelector('ytd-video-renderer a[href^="/watch"]')`), { timeout: 15000 });
  const results = `https://www.youtube.com/results?search_query=${encodeURIComponent(QUERY)}`;
  await go(results);
  await listed().catch(async () => {
    row.again = { page: await read('location.pathname'), ready: await read('document.readyState'), renderers: await read('document.querySelectorAll("ytd-video-renderer").length'), bar: await app.evaluate('document.querySelector("#address-bar").value') };
    console.log('  the list did not come', JSON.stringify(row.again));
    // Another address: up to 3.0.2 giving the lost one again only reloads the page that stayed.
    await go(results + '&again=1');
    await listed();
  });
  await sleep(1500);
  // The engine wants a person's gesture before it plays sound.
  const tab = await id();
  for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id: tab, method: 'Input.dispatchMouseEvent', params: { type, x: 3, y: 300, button: 'left', clickCount: 1 } });
  if (await read(FILM)) {
    await until('the picture', () => read('!!window.__f.frame'), { timeout: 40000, interval: 100 }).catch(() => {});
    row.film = await read('window.__f');
    if (row.film.frame) {
      await read(`(document.querySelector('#movie_player').setPlaybackQualityRange?.('hd1080', 'hd1080'), true)`);
      const asked = Date.now();
      await until('1080 lines', async () => (await read(QUALITY)).h >= 1080, { timeout: 12000, interval: 100 }).then(() => (row.to1080 = Date.now() - asked), () => (row.to1080 = null));
      // The change of quality itself drops pictures.
      await sleep(2000);
      const a = await read(QUALITY);
      await sleep(PLAY_MS);
      const b = await read(QUALITY);
      row.play = { height: b.h, frames: b.total - a.total, dropped: b.dropped - a.dropped, seconds: b.t - a.t, stalls: (await read('window.__f.stalls ?? 0')), paused: b.paused };
    }
  }
  appendFileSync(out, JSON.stringify(row) + '\n');
  console.log(`${pair} ${side.name} ${phase}: search ${row.search?.toFixed(0)} content ${row.content?.toFixed(0)} lcp ${row.lcp?.toFixed(0)} frame ${row.film?.frame?.toFixed(0)} ${row.play ? `${row.play.height}p ${row.play.dropped}/${row.play.frames}` : ''}`);
}

async function copy(side, pair) {
  const app = await startStandalone('Synthetic-Tube!7391', { name: `yt-${side.name}`, port: port++, program: side.program });
  try {
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, shield_enabled: side.shield, restore_session: false } });
    for (const phase of ['cold', 'warm']) {
      await app.restart();
      await app.waitFor('#address-bar');
      await sleep(1500);
      await visit(app, side, phase, pair).catch((e) => { appendFileSync(out, JSON.stringify({ pair, side: side.name, phase, failed: e.message }) + '\n'); console.log(`${pair} ${side.name} ${phase}: ${e.message}`); });
    }
  } finally {
    app.stop();
    await sleep(1000);
  }
}
for (let pair = 1; pair <= Number(pairs); pair++) for (const side of pair % 2 ? [A, B] : [B, A]) await copy(side, pair);
