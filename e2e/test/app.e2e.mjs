import assert from 'node:assert/strict';
import { dpr, evalInPane, panes, placeholderRects, session, shot, sleep, typeAddress, until, views, visiblePanes } from './helpers.mjs';

const $ = (sel) => session.browser.$(sel);
const $$ = (sel) => session.browser.$$(sel);
const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const near = (a, b, tol = 3) => Math.abs(a - b) <= tol;

const allHidden = async () => (await visiblePanes()).length === 0;
const someVisible = async () => (await visiblePanes()).length > 0;

async function expectPagesHiddenWhile(open, close, overlaySelector, shotName) {
  assert.ok((await visiblePanes()).length > 0, 'precondition: a page is visible before the overlay opens');
  await open();
  await until('every native page hidden', allHidden);
  const overlay = await $(overlaySelector);
  await overlay.waitForDisplayed({ timeout: 5000 });
  // The glass UI really is what is on top: its centre point hits the overlay, not the page placeholder.
  const hit = await session.browser.execute((sel) => {
    const el = document.querySelector(sel);
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!top && el.contains(top);
  }, overlaySelector);
  assert.ok(hit, `${overlaySelector} is not the topmost element at its own centre`);
  await sleep(350); // let the enter animation finish before taking the picture
  await shot(shotName);
  await close();
  await until('pages visible again', someVisible);
}

describe('KUZGUN desktop — native child webviews', function () {
  it('boots to the first-run wizard', async () => {
    await $('main').waitForDisplayed({ timeout: 30000 });
    await $('button=Başla').waitForDisplayed({ timeout: 15000 });
    await shot('01-onboarding');
  });

  it('creates the vault with a strong password and lands in the browser', async () => {
    await $('button=Başla').click();
    await $('button=Devam').waitForClickable({ timeout: 5000 });
    await $('button=Devam').click();

    const pw = await $('//label[normalize-space()="Ana parola"]/../input');
    const pw2 = await $('//label[normalize-space()="Parolayı doğrulayın"]/../input');
    await pw.waitForDisplayed({ timeout: 5000 });
    await pw.setValue(PASSWORD);
    await pw2.setValue(PASSWORD);
    const ack = (await $$('form input[type="checkbox"]'))[1];
    await ack.click();

    const create = await $('button=Kasayı oluştur');
    await create.waitForEnabled({ timeout: 5000 });
    await shot('02-wizard-password');
    await create.click();
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 90000 }); // Argon2id 64 MB × 3
    await $('#address-bar').waitForDisplayed({ timeout: 10000 });
  });

  it('starts with no native page: the start page is HTML', async () => {
    assert.equal((await panes()).length, 0);
    await $('[data-testid="start-page"]').waitForDisplayed({ timeout: 5000 });
  });

  it('is one frameless HUD cockpit: drag strip, tabs, custom window controls, command deck', async () => {
    const strip = await $('[data-tauri-drag-region]');
    await strip.waitForDisplayed({ timeout: 5000 });
    const top = await session.browser.execute(() => {
      const r = document.querySelector('[data-tauri-drag-region]').getBoundingClientRect();
      return { top: r.top, h: r.height };
    });
    assert.equal(top.top, 0, 'the drag strip is the very top of the window (no OS title bar above it)');
    assert.ok(top.h >= 36 && top.h <= 48, `drag strip height ${top.h}`);
    for (const label of ['Küçült', 'Büyüt', 'Pencereyi kapat', 'Geri', 'İleri', 'Yenile']) {
      assert.ok(await $(`[aria-label="${label}"]`).isDisplayed(), `${label} is on screen`);
    }
    assert.match(await $('header').getText(), /SHIELD ON/);
    await shot('02b-cockpit');
  });

  it('loads https://www.youtube.com in a child webview (no X-Frame-Options refusal)', async () => {
    await typeAddress('https://www.youtube.com');
    const yt = await until(
      'YouTube pane loaded',
      async () => {
        const p = (await panes()).find((v) => v.url.includes('youtube.com') && v.title);
        return p;
      },
      { timeout: 60000, interval: 500 },
    );
    assert.ok(yt.visible, 'the page pane is visible');
    assert.ok(!/^(edge|chrome-error|about):/.test(yt.url), `landed on an error page: ${yt.url}`);
    assert.ok(yt.w > 400 && yt.h > 300, `pane has a real size: ${yt.w}×${yt.h}`);

    // It sits exactly where the UI's placeholder is (below the chrome, above the status bar).
    const [ph] = await placeholderRects();
    assert.ok(near(yt.x, ph.x) && near(yt.y, ph.y) && near(yt.w, ph.w) && near(yt.h, ph.h), `pane ${JSON.stringify(yt)} vs placeholder ${JSON.stringify(ph)}`);
    // …and that box starts exactly at the bottom edge of the frameless cockpit (drag strip + command deck).
    const chromeBottom = await session.browser.execute(() => document.querySelector('header').getBoundingClientRect().bottom * window.devicePixelRatio);
    assert.ok(near(yt.y, chromeBottom, 2), `pane top ${yt.y} must equal the cockpit's bottom edge ${chromeBottom}`);
    const main = (await views()).find((v) => v.label === 'main');
    assert.ok(yt.x >= 0 && yt.y + yt.h <= main.h && yt.x + yt.w <= main.w, `pane ${JSON.stringify(yt)} stays inside the shell window ${main.w}×${main.h}`);

    // The tab strip followed the page title.
    const tabText = await $('[role="tab"][aria-selected="true"]').getText();
    assert.ok(tabText && !/Yeni Sekme/.test(tabText), `tab title not updated: "${tabText}"`);
    await sleep(1500);
    await shot('03-youtube');

    // The cockpit's Yenile button reloads the page in place: same pane, same address, still visible.
    await $('[aria-label="Yenile"]').click();
    await sleep(2500);
    const again = (await panes()).find((v) => v.label === yt.label);
    assert.ok(again && again.visible && again.url.includes('youtube.com'), 'pane survives a reload from the cockpit');
  });

  it('a second tab (Google, which sends X-Frame-Options: SAMEORIGIN) loads too; switching tabs hides/shows pages', async () => {
    await $('[aria-label="Yeni sekme"]').click();
    await until('YouTube pane hidden while the new tab is active', allHidden);
    await typeAddress('https://www.google.com');
    const g = await until('Google pane loaded', async () => (await panes()).find((v) => v.url.includes('google.') && v.title && v.visible), {
      timeout: 60000,
      interval: 500,
    });
    assert.ok(!/^(edge|chrome-error|about):/.test(g.url), `landed on an error page: ${g.url}`);
    const yt = (await panes()).find((v) => v.url.includes('youtube.com'));
    assert.equal(yt.visible, false, 'the inactive tab keeps its page, hidden');

    // switch back to the first tab
    await (await $$('[role="tab"]'))[0].click();
    await until('YouTube visible again', async () => (await visiblePanes()).some((v) => v.url.includes('youtube.com')));
    assert.ok(!(await visiblePanes()).some((v) => v.url.includes('google.')), 'Google hidden now');
    // …and back, ready for the split test
    await (await $$('[role="tab"]'))[1].click();
    await until('Google visible again', async () => (await visiblePanes()).some((v) => v.url.includes('google.')));
  });

  it('split view puts two pages side by side', async () => {
    await $('[aria-label="Bölünmüş görünüm"]').click();
    await $('[data-testid="pane-split"]').waitForDisplayed({ timeout: 5000 });
    const two = await until('two visible panes', async () => {
      const v = await visiblePanes();
      return v.length === 2 ? v : null;
    });
    const [left, right] = [...two].sort((a, b) => a.x - b.x);
    assert.ok(left.x < right.x, 'left pane starts left of the right pane');
    assert.ok(right.x >= left.x + left.w, `panes do not overlap (left ends ${left.x + left.w}, right starts ${right.x})`);
    assert.ok(right.x - (left.x + left.w) < 40, 'only the divider sits between them');
    assert.ok(near(left.y, right.y) && near(left.h, right.h), 'same top and height');
    assert.ok(Math.abs(left.w - right.w) < 40, `roughly equal halves at the default ratio: ${left.w} vs ${right.w}`);

    const ph = await placeholderRects();
    assert.equal(ph.length, 2);
    for (const v of two) {
      const match = ph.some((p) => near(v.x, p.x) && near(v.y, p.y) && near(v.w, p.w) && near(v.h, p.h));
      assert.ok(match, `native pane ${v.label} matches a placeholder`);
    }
    await sleep(800);
    await shot('04-split');
  });

  it('X-Ray hides the native pages and the glass panel is on top', async () => {
    await expectPagesHiddenWhile(
      () => $('[aria-label="X-Ray aç/kapat"]').click(),
      () => $('[aria-label="X-Ray aç/kapat"]').click(),
      'aside[aria-label^="X-Ray"]',
      '05-xray',
    );
    await $('aside[aria-label^="X-Ray"]').waitForDisplayed({ reverse: true, timeout: 5000 });
  });

  it('Theme Studio hides the native pages and the dialog is on top', async () => {
    await expectPagesHiddenWhile(
      () => $('[aria-label="Tema Stüdyosu"]').click(),
      async () => {
        await $('button=Vazgeç').click();
      },
      '[role="dialog"]',
      '06-theme',
    );
  });

  it('the Radial Command Ring (toolbar) hides the native pages', async () => {
    await expectPagesHiddenWhile(
      () => $('[aria-label="Komut halkası"]').click(),
      () => session.browser.keys('Escape'),
      '[data-ring]',
      '07-ring-toolbar',
    );
  });

  it('holding the right mouse button INSIDE a page opens the ring (page → shell channel)', async () => {
    const target = (await visiblePanes())[0];
    await evalInPane(
      target.label,
      `(() => { const o = { bubbles: true, cancelable: true, button: 2, clientX: 200, clientY: 150, view: window };
         document.dispatchEvent(new MouseEvent('mousedown', o)); })()`,
    );
    await until('ring open and pages hidden', async () => (await $('[data-ring]').isDisplayed()) && (await allHidden()), { timeout: 8000 });
    await shot('08-ring-from-page');
    await session.browser.keys('Escape');
    await until('pages visible again', someVisible);
  });

  it('Summarise opens its panel with the pages hidden', async () => {
    await expectPagesHiddenWhile(
      () => $('[aria-label="Sayfayı özetle"]').click(),
      async () => {
        await $('section[aria-label="Sayfa özeti"] button').click();
      },
      'section[aria-label="Sayfa özeti"]',
      '09-summary',
    );
  });

  it('Ctrl+Shift+X morphs into the decoy: pages gone, fake news/weather on screen', async () => {
    await $('body').click({ x: 5, y: 5 }).catch(() => {});
    const t0 = Date.now();
    await session.browser.keys(['Control', 'Shift', 'x']);
    await $('[data-testid="ghost-decoy"]').waitForDisplayed({ timeout: 3000 });
    const took = Date.now() - t0;
    assert.ok(took < 2500, `decoy took ${took} ms`);
    await until('no native page left', async () => (await panes()).length === 0);
    assert.equal((await visiblePanes()).length, 0);
    const title = await session.browser.getTitle();
    assert.ok(!/KUZGUN/i.test(title), `window title must not give the app away: "${title}"`);
    const text = await $('[data-testid="ghost-decoy"]').getText();
    assert.ok(text.length > 40, 'decoy has real content');
    await sleep(600);
    await shot('10-ghost-decoy');
  });

  it('Ctrl+Shift+X again returns to the browser and the pages come back', async () => {
    await session.browser.keys(['Control', 'Shift', 'x']);
    await $('[data-testid="ghost-decoy"]').waitForDisplayed({ reverse: true, timeout: 5000 });
    // Ghost Mode turns split view off by design: both tabs are back, the active one is on screen.
    await until('both pages recreated, active one visible', async () => (await panes()).length === 2 && (await visiblePanes()).length === 1, {
      timeout: 60000,
      interval: 500,
    });
    // …and it converges on exactly the placeholder's box (layout may settle a frame after creation).
    await until('restored page matches its placeholder', async () => {
      const [v] = await visiblePanes();
      const [ph] = await placeholderRects();
      return v && ph && near(v.x, ph.x) && near(v.y, ph.y) && near(v.w, ph.w) && near(v.h, ph.h) && v.w > 1000;
    });
  });

  it('Ctrl+Shift+X pressed while a PAGE has the keyboard also triggers Ghost Mode', async () => {
    const p = (await visiblePanes())[0];
    await evalInPane(
      p.label,
      `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'X', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))`,
    );
    await $('[data-testid="ghost-decoy"]').waitForDisplayed({ timeout: 8000 });
    await until('no native page left', async () => (await panes()).length === 0);
  });

  it('locking the vault closes every page webview', async () => {
    await session.browser.keys(['Control', 'Shift', 'x']);
    await $('[data-testid="ghost-decoy"]').waitForDisplayed({ reverse: true, timeout: 5000 });
    await until('pages recreated', async () => (await visiblePanes()).length > 0, { timeout: 60000, interval: 500 });
    await $('[aria-label="Kasayı kilitle"]').click();
    await $('//label[normalize-space()="Ana parola"]/../input').waitForDisplayed({ timeout: 10000 });
    await until('all page webviews closed', async () => (await panes()).length === 0);
    const v = await views();
    assert.deepEqual(v.map((x) => x.label), ['main']);
  });
});
