// Opens the finished gallery straight from the disk and uses it: node check-gallery.mjs <index.html> <Chromium browser> <new folder>
// The browser runs headless with a new, empty profile inside the folder. The page must not ask anything outside its own folder.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { connect } from '../test/standalone.mjs';
import { sleep, until } from '../test/helpers.mjs';

const [index, binary, output] = process.argv.slice(2).map((p) => p && resolve(p));
if (!index || !binary || !output || existsSync(output)) throw Error('Expected the page, a browser and a new folder');
mkdirSync(output, { recursive: true });
const profile = join(output, 'profile');
const child = spawn(binary, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--do-not-de-elevate', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const step = (text) => console.log('ok ', text);
try {
  const port = await until('the browser endpoint', () => readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0], { timeout: 25000, interval: 100 });
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const page = await connect(target.webSocketDebuggerUrl);
  const ask = (x) => page.evaluate(x);
  await page.send('Page.enable');
  await page.send('Page.navigate', { url: pathToFileURL(index).href });
  await until('the page', () => ask('document.readyState === "complete" && document.querySelectorAll("#screens .card").length > 0'), { timeout: 20000 });
  // Every picture, including those far below, and every film's first frame.
  const files = await ask(`(async () => {
    const all = [...document.images]; all.forEach((i) => { i.loading = 'eager'; });
    await Promise.all(all.map((i) => i.complete ? 0 : new Promise((r) => { i.addEventListener('load', r); i.addEventListener('error', r); })));
    const films = [...document.querySelectorAll('video')];
    await Promise.all(films.map((v) => v.readyState ? 0 : new Promise((r) => { v.addEventListener('loadedmetadata', r); v.addEventListener('error', r); })));
    return { pictures: document.images.length, broken: [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src), films: films.length, badFilms: films.filter((v) => !v.videoWidth).map((v) => v.src), gaps: [...document.querySelectorAll('.gap')].map((g) => g.textContent) };
  })()`);
  assert.deepEqual(files.broken, []); assert.deepEqual(files.badFilms, []);
  step(`${files.pictures} pictures and ${files.films} films open; said to be missing: ${files.gaps.join(' | ') || 'nothing'}`);
  assert.ok(await ask('document.documentElement.scrollWidth <= innerWidth && document.querySelector("nav").scrollWidth <= document.querySelector("nav").clientWidth'), 'something is wider than the window');
  const outside = await ask('performance.getEntriesByType("resource").map((r) => r.name).filter((n) => !n.startsWith("file:"))');
  assert.deepEqual(outside, []); step('nothing is asked outside the folder');
  const count = () => ask('document.querySelectorAll("#screens .card").length');
  const press = (group, value) => ask(`document.querySelector('#${group} [data-v="${value}"]').click()`);
  const all = await count(); await press('looks', 'light'); const light = await count(); await press('looks', 'dark'); const dark = await count();
  assert.equal(light + dark, all); await press('kinds', 'both'); const both = await count(); await press('kinds', 'new'); assert.equal(both + (await count()), dark);
  await press('kinds', 'gone'); step(`filters: ${all} pictures, ${light} light, ${dark} dark, ${both} with a before, ${await count()} missing`);
  await press('looks', ''); await press('kinds', 'both');
  await ask('(() => { const f = document.querySelector("#find"); f.value = "kilit"; f.dispatchEvent(new Event("input")); })()');
  assert.ok((await count()) > 0 && (await count()) < all); step(`search: ${await count()} for "kilit"`);
  await ask('document.querySelector("#screens .card").focus(); document.querySelector("#screens .card").click()');
  for (const mode of ['wipe', 'side', 'before', 'after']) { await press('modes', mode); await sleep(150); assert.ok(await ask('[...document.querySelectorAll("#stage img")].length > 0 && [...document.querySelectorAll("#stage img")].every((i) => i.naturalWidth)'), mode); }
  await press('modes', 'wipe'); await ask('(() => { const s = document.querySelector("#slide"); s.value = 30; s.dispatchEvent(new Event("input")); })()');
  assert.equal(await ask('document.querySelector("#wipe").style.getPropertyValue("--cut")'), '30%');
  const name = () => ask('document.querySelector("#name").textContent'); const first = await name();
  await ask('document.querySelector("#stage").focus()'); await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  assert.notEqual(await name(), first);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await until('the viewer closes', () => ask('!document.querySelector("#viewer").open'));
  assert.equal(await ask('document.activeElement.className'), 'card'); step('slider, side by side, before, after, arrow keys, Escape and focus back');
  const links = await ask('[...document.querySelectorAll("nav a")].filter((a) => !document.querySelector(a.getAttribute("href"))).length'); assert.equal(links, 0);
  const away = await ask('[...document.querySelectorAll("a[href]")].map((a) => a.href).filter((h) => !h.startsWith("file:"))'); step(`links: every heading is there; ${away.length} lead outside`);
  await ask('(() => { const f = document.querySelector("#find"); f.value = ""; f.dispatchEvent(new Event("input")); })()'); await press('kinds', '');
  assert.equal(await ask('document.querySelectorAll("#rows tr").length'), 204); step(await ask('document.querySelector("#verdicts").textContent'));
  for (const id of ['ekranlar', 'kurulum', 'performans', 'kabul']) {
    await ask(`document.querySelector('#${id}').scrollIntoView()`); await sleep(400);
    writeFileSync(join(output, `${id}.png`), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  }
} finally { child.kill(); }
