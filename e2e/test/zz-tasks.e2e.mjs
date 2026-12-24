// Tasks of the control list that no test walked from end to end, in a real window of a test copy.
import assert from 'node:assert/strict'; 
import { execFileSync } from 'node:child_process';
const T = './';
const { sleep, until } = await import(T + 'helpers.mjs'); const { startSite } = await import(T + 'server.mjs'); const { startStandalone } = await import(T + 'standalone.mjs');
const note = (id, x) => console.log(`::notice::${JSON.stringify({ id, ...x }).slice(0, 900)}`);
describe('tasks', function () {
  this.timeout(120000); let app, site;
  before(async () => { site = await startSite(); app = await startStandalone('Synthetic-Task!7402', { name: 'gorev' }); await app.restart(); await app.waitFor('#address-bar'); });
  after(async () => { app?.stop(); await site?.close(); });
  const views = () => app.call('e2e_views'); const page = async () => (await views()).find((v) => v.visible && v.label.startsWith('pane-'));
  const popup = (script) => app.call('e2e_popup_read', { script });
  const read = async (script) => app.call('e2e_pane_read', { id: (await page()).label.slice(5), script });
  const key = (name, more = {}) => app.evaluate(`(document.activeElement ?? window).dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key: name, bubbles: true, cancelable: true, ...more })})) && 0`);
  const visit = async (path) => { await app.type('#address-bar', path.includes(':') ? path : site.url + path); await app.enter(); await sleep(300); if (!path.startsWith('kuzgun')) await until(path, async () => (await page())?.url.endsWith(path), { timeout: 20000 }); await app.evaluate('document.activeElement?.blur()'); };
  const tab = async (path) => { await key('t', { ctrlKey: true }); await sleep(350); await visit(path); };
  const tabs = () => app.evaluate(`[...document.querySelectorAll('[role=tab][data-tab]')].map((t) => t.innerText.replace(/\\s+/g, ' ').trim() + '|' + (t.getAttribute('aria-label') ?? ''))`);
  const command = async (say) => {
    await until('no popup', async () => !(await views()).some((v) => v.label === 'popup'), { timeout: 8000 });
    await key('k', { ctrlKey: true }); await until('palette', () => popup(`!!document.querySelector('[role=combobox]')`).catch(() => false), { timeout: 8000 });
    await popup(`(() => { const b = document.querySelector('[role=combobox]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(b, ${JSON.stringify(say)}); b.dispatchEvent(new Event('input', { bubbles: true })); return 0; })()`); await sleep(250);
    await popup(`(() => { const o = [...document.querySelectorAll('[role=option]')].find((x) => x.innerText.startsWith(${JSON.stringify(say)})); o.click(); return 0; })()`); await sleep(700);
  };
  const say = (text) => app.evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`);
  const button = (text) => app.evaluate(`(() => { const b = [...document.querySelectorAll('button')].filter((x) => x.innerText.trim() === ${JSON.stringify(text)}).at(-1); if (!b) return false; b.click(); return true; })()`);
  const settings = async () => (await app.call('vault_snapshot')).data.settings;

  it('E54 a reassigned shortcut works with a real key and the old one goes quiet', async () => {
    await visit('second'); const s = await settings(); await app.call('vault_update_settings', { settings: { ...s, shortcuts: { ...s.shortcuts, new_tab: 'ctrl+e' } } });
    await app.restart(); await app.waitFor('#address-bar'); await visit('second'); const id = (await page()).label.slice(5); const before = (await tabs()).length;
    await app.call('e2e_ctrl_press', { id, vk: 84 }); await sleep(1000); assert.equal((await tabs()).length, before, 'Ctrl+T moved away');
    await app.call('e2e_ctrl_press', { id, vk: 69 }); await until('a new tab from Ctrl+E', async () => (await tabs()).length === before + 1, { timeout: 8000 });
    const now = await settings(); await app.call('vault_update_settings', { settings: { ...now, shortcuts: s.shortcuts } }); await app.restart(); await app.waitFor('#address-bar'); note('E54', { before, moved: true });
  });
  it('U05 doubles: shown first, the pinned and the one with written text stay', async () => {
    await visit('film'); await read(`(document.querySelector('#not').focus(), 1)`); const id = (await page()).label.slice(5);
    await app.call('e2e_pane_cdp', { id, method: 'Input.insertText', params: { text: 'yarım kalan yazı' } }); await sleep(400);
    await tab('film'); await tab('film'); await tab('makale'); const before = (await tabs()).length;
    await command('Yinelenen sekmeleri toparla');
    const seen = await app.evaluate(`document.querySelector('[role=dialog]').innerText`); const picked = await app.evaluate(`[...document.querySelectorAll('[role=dialog] input[type=checkbox]')].map((c) => c.checked)`);
    await button('Vazgeç'); await sleep(300); assert.equal((await tabs()).length, before, 'nothing closes when it is given up');
    assert.ok(picked.every((x) => !x), 'nothing is chosen for the user while there is unsent text');
    await command('Yinelenen sekmeleri toparla'); await app.evaluate(`document.querySelectorAll('[role=dialog] input[type=checkbox]').forEach((c) => c.click())`); await sleep(200); await app.evaluate(`[...document.querySelectorAll('[role=dialog] button')].at(-1).click()`); await sleep(900);
    const left = await tabs(); const films = (await Promise.all((await views()).filter((v) => v.label.startsWith('pane-') && v.url.endsWith('film')).map((v) => app.call('e2e_pane_read', { id: v.label.slice(5), script: `document.querySelector('#not').value` }))));
    note('U05', { before, after: left.length, picked, seen: seen.slice(0, 300), films }); assert.ok(left.length < before); assert.ok(films.includes('yarım kalan yazı'), 'the written one is kept');
  });
  it('U11 a region of the page: given up, begun again', async () => {
    await tab('makale'); const out = [];
    for (let i = 0; i < 2; i++) { await command('Ekran görüntüsü: bölge seç'); await until('the picture', () => app.evaluate(`!!document.querySelector('[role=dialog]')`), { timeout: 10000 }); out.push(await app.evaluate(`document.querySelector('[role=dialog]').innerText.slice(0, 160)`)); if (i === 0) { for (let k = 0; k < 3 && (await app.evaluate(`!!document.querySelector('[role=dialog]')`)); k++) { await key('Escape'); await sleep(400); } assert.equal(await app.evaluate(`!!document.querySelector('[role=dialog]')`), false, 'Escape gives it up'); assert.ok(await page(), 'the page is back'); } }
    note('U11', { out }); for (let k = 0; k < 3; k++) { await key('Escape'); await sleep(300); }
  });
  it('U17 one page out of the history, the rest stays', async () => {
    await tab('makale'); await visit('film'); await sleep(600); const list = async () => (await app.call('vault_snapshot')).data.history.map((h) => h.url); const before = await list();
    await command('Geçmişi aç'); await app.waitFor('[data-testid=history-page]'); await app.evaluate(`[...document.querySelectorAll('[data-testid=history-page] button')].find((b) => /Film Sayfası.*kaydını sil/.test(b.getAttribute('aria-label') || '')).click()`); await sleep(900);
    const after = await list(); note('U17', { before: before.length, after: after.length }); assert.equal(after.length, before.length - 1); assert.ok(!after.some((u) => u.endsWith('film')) && after.some((u) => u.endsWith('makale')));
  });
  it('U18 the search service, changed and put back', async () => {
    const was = (await settings()).search_cockpit; await visit('kuzgun://settings'); await sleep(700);
    const flip = async () => { await app.evaluate(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith('Arama ve temizlik'))?.click()`); await sleep(400); const ok = await app.evaluate(`(() => { const s = [...document.querySelectorAll('.kz-setting')].find((x) => x.innerText.startsWith('KUZGUN Arama'))?.querySelector('button'); if (!s) return false; s.click(); return true; })()`); assert.ok(ok, 'the switch is there'); await sleep(700); };
    const where = async () => { await key('t', { ctrlKey: true }); await sleep(400); await app.type('#address-bar', 'kuzgun kuşu'); await app.enter(); await until('a search', async () => /google|duckduckgo/.test((await page())?.url ?? ''), { timeout: 20000 }); return new URL((await page()).url).hostname; };
    await flip(); assert.equal((await settings()).search_cockpit, !was); const one = await where(); await visit('kuzgun://settings'); await sleep(700); await flip(); assert.equal((await settings()).search_cockpit, was); const two = await where();
    note('U18', { one, two }); assert.notEqual(one, two);
  });
  it('U24 only the look goes back to the first one', async () => {
    const s = await settings(); await app.call('vault_update_settings', { settings: { ...s, compact_bar: false, show_status_bar: true, tab_width: 180, shield_enabled: false } }); const h = (await app.call('vault_snapshot')).data.history.length; await app.restart(); await app.waitFor('#address-bar');
    await visit('kuzgun://settings'); await sleep(800); let done = false;
    const names = await app.evaluate(`[...document.querySelectorAll('nav button, aside button, [role=tablist] button, main button')].map((b) => b.innerText.trim()).filter((t) => t && t.length < 40)`);
    for (const n of names) { if (await app.evaluate(`document.body.innerText.includes('İlk görünüme dön')`)) break; await button(n); await sleep(250); }
    done = await button('Sıfırla'); await sleep(1200); const now = await settings(); note('U24', { done, compact: now.compact_bar, width: now.tab_width, shield: now.shield_enabled, history: [h, (await app.call('vault_snapshot')).data.history.length] });
    assert.ok(done); assert.equal(now.compact_bar, true); assert.equal(now.tab_width, 208); assert.equal(now.shield_enabled, false, 'a setting that is no look stays'); assert.ok((await app.call('vault_snapshot')).data.history.length >= h);
  });
  it('T38 five thousand visits: the newest 2000 stay and the last thing typed wins', async function () {
    this.timeout(600000);
    for (let i = 0; i < 5000; i++) await app.call('history_record', { url: `https://site-${i % 400}.example/yazi/${i}`, title: `Deneme yazısı ${i} ${i % 7 ? 'kuş' : 'çınar ağacı'}` });
    await app.restart(); await app.waitFor('#address-bar'); await command('Geçmişi aç'); await app.waitFor('[data-testid=history-page]');
    const kept = (await app.call('vault_snapshot')).data.history.length;
    const ms = await app.evaluate(`new Promise((done) => { const b = document.querySelector('[data-testid=history-page] input'); const put = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; const t = performance.now(); for (const q of ['ç', 'çı', 'çınar', 'yazısı', 'yazısı 4999']) { put.call(b, q); b.dispatchEvent(new Event('input', { bubbles: true })); } requestAnimationFrame(() => requestAnimationFrame(() => done(Math.round(performance.now() - t)))); })`);
    await sleep(800); const shown = await app.evaluate(`document.querySelector('[data-testid=history-page]').innerText.replace(/\\s+/g, ' ').slice(0, 260)`);
    note('T38', { kept, ms, shown }); assert.equal(kept, 2000); assert.ok(/4999/.test(shown) && !/çınar/.test(shown), shown); assert.ok(ms < 500, String(ms));
  });
  const film = async () => { const id = (await page()).label.slice(5); await until('the film plays', async () => { for (const type of ['mousePressed', 'mouseReleased']) await app.call('e2e_pane_cdp', { id, method: 'Input.dispatchMouseEvent', params: { type, x: 60, y: 60, button: 'left', clickCount: 1 } }); return app.call('e2e_pane_read', { id, script: '!!film.srcObject && film.videoWidth > 0 && !film.paused' }); }, { timeout: 15000, interval: 300 }); return id; };
  it('T14 a hundred tabs do not stop the one that plays', async () => {
    await tab('film?v=9'); const id = await film(); await app.call('e2e_pane_read', { id, script: '(window.mark = 7, 1)' });
    for (let i = 0; i < 30; i++) await tab('second?n=' + i);
    const at = async () => ({ tabs: (await tabs()).length, panes: (await views()).filter((v) => v.label.startsWith('pane-')).length, film: await app.call('e2e_pane_read', { id, script: 'JSON.stringify([window.mark, film.paused, film.currentTime > 0])' }), sound: await app.call('panes_audible') });
    const early = await at(); await app.evaluate(`(() => { for (let i = ${early.tabs}; i < 100; i++) document.querySelector('[aria-label="Yeni sekme"]').click(); return 0; })()`); await sleep(3000);
    const full = await at(); await app.evaluate(`document.querySelector('[role="tab"][data-tab="${id}"]').click()`); await until('the film in front', async () => (await page())?.label === 'pane-' + id, { timeout: 15000 }); await sleep(800); const back = await at();
    note('T14', { early, full, back }); for (const x of [early, full, back]) { assert.equal(x.film, '[7,false,true]'); assert.equal(x.sound.length, 1); } assert.ok(full.tabs >= 100);
  });
  it('T05 a film, a transfer and the lock at once', async () => {
    const id = (await page()).label.slice(5); await app.call('e2e_pane_eval', { id, script: "location.href = '/ranged'" });
    await until('the transfer runs', async () => (await app.call('downloads_list')).some((d) => d.file_name === 'parcali.bin' && d.state === 'active' && d.received > 0), { timeout: 15000, interval: 50 });
    const playing = (await app.call('panes_audible')).length; await app.click('[aria-label^="Kasayı kilitle"]'); await until('no page is left', async () => !(await views()).some((v) => v.label.startsWith('pane-')), { timeout: 10000 });
    const text = await app.evaluate('document.body.innerText + document.title'); const sound = await app.call('panes_audible').catch(() => []); const list = await app.call('downloads_list').then((d) => d.map((x) => x.state), (e) => 'refused: ' + String(e.message ?? e).slice(0, 80));
    note('T05', { playing, sound, list, text: text.replace(/\s+/g, ' ').slice(0, 200) }); assert.equal(playing, 1); assert.deepEqual(sound, []); assert.ok(!/Film|parcali|127\.0\.0\.1/.test(text), text);
  });
  it('U09 the folder of a saved file opens', async () => {
    await app.restart(); await app.waitFor('#address-bar'); await visit('second'); const id = (await page()).label.slice(5); await app.call('e2e_pane_eval', { id, script: "location.href = '/ranged'" });
    const done = await until('it is here', async () => (await app.call('downloads_list')).find((d) => d.file_name === 'parcali.bin' && d.received === d.total && d.state !== 'active'), { timeout: 40000 });
    await command('İndirmeleri aç'); await app.waitFor('[data-testid=downloads-page]'); await button('Kaydet'); await until('kept', async () => (await app.call('downloads_list')).find((d) => d.id === done.id)?.state === 'saved', { timeout: 10000 }); await sleep(500); assert.ok(await button('Klasörde göster'));
    const open = await until('a window of the folder', () => execFileSync('powershell', ['-NoProfile', '-Command', "(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Document.Folder.Self.Path + ' | ' + (@($_.Document.SelectedItems() | ForEach-Object Name) -join ',') }"], { encoding: 'utf8' }).trim(), { timeout: 40000, interval: 2000 });
    note('U09', { open: open.split(/[\\/]/).slice(-2).join('/') }); assert.match(open, /Downloads/);
  });
});
