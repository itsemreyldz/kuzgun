// Faz 7 on the real engine: a board with a live page on it, kept in the vault.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { unlock } from './hooks.mjs';
import { dpr, paneRead, panes, session, shot, tool, typeAddress, until, visiblePanes } from './helpers.mjs';
import { startSite } from './server.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const $ = (selector) => session.browser.$(selector);
const click = async (text) => {
  const button = await $(`//section[@data-testid="canvas"]//button[normalize-space()="${text}"]`);
  await button.waitForClickable({ timeout: 10000 });
  await button.click();
};
const cardPage = async () => (await visiblePanes()).find((v) => v.label.startsWith('pane-card-') && v.title);
const box = () =>
  session.browser.execute(() => {
    const r = document.querySelector('[data-testid="canvas-live"]')?.getBoundingClientRect();
    return r && { x: r.left * devicePixelRatio, y: r.top * devicePixelRatio, w: r.width * devicePixelRatio, h: r.height * devicePixelRatio };
  });
const near = (a, b) => Math.abs(a - b) <= 3;
const sits = async (what) =>
  until(what, async () => {
    const [view, at] = [await cardPage(), await box()];
    return view && at && ['x', 'y', 'w', 'h'].every((k) => near(view[k], at[k])) && view;
  });

describe('KUZGUN desktop — canvas', function () {
  let site;
  const page = () => `${site.url.replace('127.0.0.1', 'localhost')}akis`;

  before(async () => (site = await startSite()));
  after(() => site.close());

  it('draws a live page exactly in its card, follows a drag and closes it on leaving', async () => {
    await tool('Çalışma tuvali');
    await click('Yeni pano');
    await click('Web kartı');
    const address = await $('//input[@aria-label="Kartın adresi"]');
    await address.setValue(page());
    await session.browser.keys(['Enter']);
    const before = await sits('the page in its card');
    await shot('tuval');

    const grip = await $('//section[@data-card="web"]/header/span');
    await session.browser.action('pointer').move({ origin: grip }).down().move({ origin: 'pointer', x: 60, y: 40 }).up().perform();
    const after = await sits('the page followed the card');
    const k = await dpr();
    assert.ok(near(after.x - before.x, 60 * k) && near(after.y - before.y, 40 * k), `moved ${after.x - before.x}, ${after.y - before.y}`);

    await click('+');
    await until('hidden when zoomed', async () => !(await cardPage()));
    assert.ok((await panes()).some((v) => v.label.startsWith('pane-card-')), 'still loaded');
    await (await $('//button[@aria-label="Görünümü sıfırla"]')).click();
    const full = await sits('back at full size');
    assert.ok(near(full.x, after.x) && near(full.y, after.y), 'zooming moved nothing');
    await $('[aria-label="Geri al"]').click();
    const undone = await sits('the page went back with its card');
    assert.ok(near(undone.x, before.x) && near(undone.y, before.y), `back at ${undone.x}, ${undone.y}`);
    await $('[aria-label="Yinele"]').click();
    const again = await sits('and forward again');
    assert.ok(near(again.x, after.x) && near(again.y, after.y), `forward at ${again.x}, ${again.y}`);

    await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    await until('closed with the canvas', async () => !(await panes()).some((v) => v.label.startsWith('pane-card-')));
  });

  it('takes a quote from a page and keeps the whole board across a lock', async () => {
    await typeAddress(page());
    const view = await until('page open', async () => (await visiblePanes()).find((v) => v.url === page() && v.title), { timeout: 30000, interval: 300 });
    await paneRead(view.label, "getSelection().selectAllChildren(document.getElementById('own')); 'ok'");
    await tool('Sayfa araçları');
    const quote = await $('//aside//button[normalize-space()="Seçimi tuvale ekle"]');
    await quote.waitForClickable({ timeout: 8000 });
    await quote.click();
    await sleep(800);
    await $('[aria-label="Paneli kapat"]').click();

    await tool('Çalışma tuvali');
    await click('Not kartı');
    await (await $('//textarea[@aria-label="Not metni"]')).setValue('bilet al');
    // Cards may lie over each other, so the buttons are pressed without aiming at them.
    for (const kind of ['note', 'quote']) {
      await session.browser.execute((k) => [...document.querySelectorAll(`[data-card="${k}"] header button`)].find((b) => b.textContent === 'Bağla').click(), kind);
    }
    await sleep(900);

    await $('[aria-label="Kasayı kilitle"]').click();
    await unlock(PASSWORD);
    await tool('Çalışma tuvali');
    const kept = await until('the board is back', () =>
      session.browser.execute(() => {
        const root = document.querySelector('[data-testid="canvas"]');
        const value = (label) => root?.querySelector(`[aria-label="${label}"]`)?.value;
        return (
          value('Not metni') !== undefined && {
            note: value('Not metni'),
            quote: value('Alıntı metni'),
            address: value('Kartın adresi'),
            lines: root.querySelectorAll('[data-testid="canvas-link"]').length,
          }
        );
      }),
    );
    assert.deepEqual(kept, { note: 'bilet al', quote: 'Başlık', address: page(), lines: 1 });
    await sits('the page is live again');
    await sleep(500);
    await shot('tuval-dolu');
  });
});
