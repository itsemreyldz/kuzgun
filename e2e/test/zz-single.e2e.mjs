// A new profile: everything in one row, nothing kept at the bottom, the address in the middle whatever the tabs do.
import assert from 'node:assert/strict';
import { sleep, TWO_ROWS, until } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Single!7402';

describe('KUZGUN desktop — the single row', function () {
  this.timeout(180000);
  let app;
  let site;
  before(async () => {
    site = await startSite();
    app = await startStandalone(PASSWORD, { name: 'single', port: 0 });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(async () => {
    app?.stop();
    await site?.close();
  });

  const page = async () => (await app.call('e2e_views')).find((v) => v.visible && v.label.startsWith('pane-'));
  const visit = async (path) => {
    await app.type('#address-bar', `${site.url}${path}`);
    await app.enter();
    await until(path, async () => (await page())?.url.endsWith(path), { timeout: 20000 });
    await app.evaluate('document.activeElement?.blur()');
  };
  const key = (name) => app.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key: name, ctrlKey: true, bubbles: true, cancelable: true })}))`);
  const row = () =>
    app.evaluate(`(() => {
      const top = document.querySelector('header').getBoundingClientRect(), at = document.querySelector('[data-testid=address]').getBoundingClientRect();
      const small = [...document.querySelectorAll('header button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 1 && (r.width < 24 || r.height < 24); }).map((b) => b.getAttribute('aria-label'));
      const on = document.querySelector('[role=tab][aria-selected=true]').getBoundingClientRect(), list = document.querySelector('[role=tablist]').getBoundingClientRect();
      return { height: top.height, centre: Math.abs(at.left + at.width / 2 - innerWidth / 2), address: at.width, footer: !!document.querySelector('footer'), panel: !!document.querySelector('aside'), small, scale: devicePixelRatio, inner: [innerWidth, innerHeight], seen: on.left >= list.left - 1 && on.right <= list.right + 1, unnamed: [...document.querySelectorAll('header button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim())).length };
    })()`);

  it('is 48 pixels high and gives the page all the rest of the window', async () => {
    await visit('makale');
    const r = await row();
    const p = await page();
    assert.equal(r.height, 48);
    assert.deepEqual([r.footer, r.panel, r.small, r.unnamed], [false, false, [], 0]);
    assert.ok(r.centre <= 1, `the address is ${r.centre} px off the middle`);
    assert.deepEqual([p.x, p.y, p.w, p.h].map((n) => Math.round(n / r.scale)), [0, 48, r.inner[0], r.inner[1] - 48]);
  });

  it('shows the site at rest and the whole address to who types', async () => {
    const rest = await app.evaluate(`document.querySelector('.kz-resting-site').innerText`);
    assert.match(rest, /127\.0\.0\.1/);
    assert.doesNotMatch(rest, /makale/);
    assert.match(await app.evaluate(`(document.querySelector('#address-bar').focus(), document.querySelector('#address-bar').value)`), /127\.0\.0\.1:\d+\/makale$/);
    await app.evaluate('document.activeElement?.blur()');
  });

  it('keeps the address in the middle and the open tab in sight with twelve tabs', async () => {
    for (let i = 0; i < 11; i++) await key('t');
    await sleep(600);
    const r = await row();
    assert.ok(r.centre <= 1, `the address is ${r.centre} px off the middle`);
    assert.ok(r.address >= 176, `the address is ${r.address} px wide`);
    assert.ok(r.seen, 'the open tab can be seen');
    // It widens when it gets a page and a name; it is still whole, with the key that closes it.
    await visit('makale');
    await sleep(500);
    const whole = await app.evaluate(`(() => { const t = document.querySelector('[role=tab][aria-selected=true]').closest('.kz-tab').getBoundingClientRect(); const l = document.querySelector('[role=tablist]').getBoundingClientRect(); return [Math.round(t.width), Math.round(l.right - t.right), Math.round(t.left - l.left)]; })()`);
    assert.ok(whole[0] >= 116 && whole[1] >= -1 && whole[2] >= -1, `the open tab is cut: ${whole}`);
    await app.waitFor('[aria-label="Tüm sekmeleri göster"]');
  });

  it('is offered, not forced, to who has the two rows, and can be taken back', async () => {
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, ...TWO_ROWS } });
    await app.call('e2e_from_two');
    await app.restart();
    await app.waitFor('[data-testid=whats-new]');
    assert.ok((await row()).height > 70, 'the two rows are still there');
    const answer = await app.evaluate(`(() => { const b = [...document.querySelectorAll('[data-testid=whats-new] button')].map((x) => x.getBoundingClientRect().bottom); return [Math.round(Math.max(...b)), Math.round(document.querySelector('.kz-home').getBoundingClientRect().bottom)]; })()`);
    assert.ok(answer[0] <= answer[1] - 48, `the answers are under the edge of the window: ${answer}`);
    await app.click('//button[normalize-space()="Sade Lykia düzenini uygula"]');
    await until('one row', async () => (await row()).height === 48);
    assert.equal((await row()).footer, false);
    await app.click('//button[normalize-space()="Geri al"]');
    await until('two rows again', async () => (await row()).height > 70);
    assert.deepEqual((await app.call('vault_snapshot')).data.settings.toolbar, TWO_ROWS.toolbar);
  });
});
