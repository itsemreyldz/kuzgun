import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { besidePanel, evalInPane, invoke, paneKey, panes, paneRead, placeholderRects, popupRead, session, shot, sleep, tabMenu, tabNames, text, tool, TWO_ROWS, typeAddress, until, views, visiblePanes, closeOwnPage, RUN } from './helpers.mjs';
import { restart } from './hooks.mjs';
import { FILE_BODY, startSite } from './server.mjs';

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
    assert.ok(await $('[aria-label="Pencereyi kapat"]').isDisplayed(), 'the frameless setup screen can be closed');
    await shot('01-onboarding');
  });

  it('asks how to open, creates the vault, and offers the rest on the last step', async () => {
    await $('button=Başla').click();
    await $('[data-way=protected]').waitForDisplayed({ timeout: 5000 });
    await shot('01b-onboarding-usage');
    await $('[data-way=protected]').click();
    await $('button=Devam').click();

    const pw = await $('//label[normalize-space()="Ana parola"]/..//input');
    const pw2 = await $('//label[normalize-space()="Parolayı doğrulayın"]/../input');
    await pw.waitForDisplayed({ timeout: 5000 });
    await pw.setValue(PASSWORD);
    await pw2.setValue(PASSWORD);
    await $('[data-testid="no-recovery"]').click();

    const create = await $('button=Kasayı oluştur');
    await create.waitForEnabled({ timeout: 5000 });
    await shot('02-wizard-password');
    await create.click();
    await $('button=KUZGUN’u başlat').waitForDisplayed({ timeout: 90000 }); // Argon2id 64 MB × 3
    assert.ok(await $('[aria-label="Pencereyi kapat"]').isDisplayed(), 'the last step can be closed too');
    // The rest can wait; whoever wants it now finds it here, and each choice is kept at once.
    await $('[data-extra=privacy]').click();
    // The privacy level is picked by clicking its card; the list below follows.
    await $('//label[.//span[normalize-space()="Hayalet"]]').click();
    await until('the preview follows the level', async () => /Hiç kaydedilmez/.test(await text('dl')));
    await $('//label[.//span[normalize-space()="Dengeli"]]').click();
    await shot('01b-onboarding-privacy');
    await $('button=Tamam').click();
    await $('[data-extra=look]').click();
    await $('//label[normalize-space()="Koyu tema"]').click();
    await $('//label[normalize-space()="Orman"]').click();
    assert.equal(await $('html').getAttribute('data-theme'), 'forest');
    await $('//label[normalize-space()="Grafit"]').click();
    await shot('01c-onboarding-look');
    await $('button=Tamam').click();
  });

  it('brings Chrome bookmarks over on the last step, then starts the browser', async () => {
    await $('[data-extra=import]').click();
    const chrome = await $('//label[normalize-space()="Chrome"]/input');
    await chrome.waitForDisplayed({ timeout: 10000 });
    assert.equal(await chrome.isSelected(), false, 'another browser is not read before it was chosen');
    await shot('02a-import');
    await chrome.click();
    await $('button=Oku').click();
    await until('the preview', async () => /2 yeni yer imi, 0 yinelenen, 1 aktarılamayan/.test(await text('main')));
    await shot('02b-import-preview');
    await $('button=2 yer imini ekle').click();
    await until('import reported', async () => /2 yer imi eklendi/.test(await text('[aria-live="polite"]')));
    await $('button=Tamam').click();
    await $('button=KUZGUN’u başlat').click();
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 10000 });
    await $('#address-bar').waitForDisplayed({ timeout: 10000 });
  });

  it('goes on in the two rows of 2.x, as the rest of this suite does', async () => {
    const { data } = await invoke('vault_snapshot');
    assert.deepEqual([data.settings.compact_bar, data.settings.show_status_bar], [true, false], 'a new profile has the single row');
    await invoke('vault_update_settings', { settings: { ...data.settings, ...TWO_ROWS } });
    await restart(PASSWORD);
    await $('#address-bar').waitForDisplayed({ timeout: 10000 });
  });

  it('starts with no native page: the start page is HTML', async () => {
    await until('no native page left', async () => (await panes()).length === 0);
    await $('[data-testid="start-page"]').waitForDisplayed({ timeout: 5000 });
  });

  it('is one frameless shell: drag strip, tabs, window controls, command bar and 26px status bar', async () => {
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
    assert.ok(await $('header [data-protecting="true"]').isDisplayed(), 'the shield is on');
    const status = await session.browser.execute(() => document.querySelector('footer').getBoundingClientRect().height);
    assert.ok(Math.abs(status - 26) < 1, `status bar height ${status}`);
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
    // …and that box starts exactly at the bottom edge of the frameless chrome (drag strip + command bar).
    const chromeBottom = await session.browser.execute(() => document.querySelector('header').getBoundingClientRect().bottom * window.devicePixelRatio);
    assert.ok(near(yt.y, chromeBottom, 2), `pane top ${yt.y} must equal the cockpit's bottom edge ${chromeBottom}`);
    const main = (await views()).find((v) => v.label === 'main');
    assert.ok(yt.x >= 0 && yt.y + yt.h <= main.h && yt.x + yt.w <= main.w, `pane ${JSON.stringify(yt)} stays inside the shell window ${main.w}×${main.h}`);

    // The tab strip followed the page title.
    const tabText = await $('[role="tab"][aria-selected="true"]').getAttribute('aria-label');
    assert.ok(tabText && !/Yeni sekme/.test(tabText), `tab title not updated: "${tabText}"`);
    await sleep(1500);
    await shot('03-youtube');

    // The Yenile button reloads the page in place: same pane, same address, still visible.
    await $('[aria-label="Yenile"]').click();
    await sleep(2500);
    const again = (await panes()).find((v) => v.label === yt.label);
    assert.ok(again && again.visible && again.url.includes('youtube.com'), 'pane survives a reload from the command bar');
  });

  it('a second tab (Google, which sends X-Frame-Options: SAMEORIGIN) loads too; switching tabs hides/shows pages', async () => {
    await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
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
    await tool('Bölünmüş görünüm');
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

  it('X-Ray opens beside the page, which stays in view', async () => {
    await tool('X-Ray aç/kapat');
    await until('the list of what was stopped', async () => /X-Ray/.test(await text('aside[role="dialog"]')));
    await until('page narrowed beside the panel', besidePanel);
    await shot('05-xray');
    await $('[aria-label="Paneli kapat"]').click();
    await $('aside[role="dialog"]').waitForDisplayed({ reverse: true, timeout: 5000 });
  });

  it('Theme Studio hides the native pages and the dialog is on top', async () => {
    await expectPagesHiddenWhile(
      () => tool('Tema Stüdyosu'),
      async () => {
        await $('button=Vazgeç').click();
      },
      '[role="dialog"]',
      '06-theme',
    );
  });

  it('the Radial Command Ring (toolbar) hides the native pages', async () => {
    await expectPagesHiddenWhile(
      () => tool('Komut halkası'),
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

  it('Summarise opens a side panel and the page stays beside it', async () => {
    await tool('Sayfayı özetle');
    await $('section[aria-label="Sayfa özeti"]').waitForDisplayed({ timeout: 8000 });
    await until('the foot names the engine', async () => /Cihaz içi özet/.test(await text('aside[role="dialog"]')));
    // The site's icon comes from the engine, as data.
    const icon = await $('aside[role="dialog"] img[data-testid="favicon"]');
    await icon.waitForExist({ timeout: 8000 });
    assert.match(await icon.getAttribute('src'), /^data:image\/png;base64,iVBOR/);
    // This page is too short to summarise: said so, with nothing to copy or save.
    await until('the empty card', async () => /yeterli metin veya altyazı bulunamadı/.test(await text('aside[role="dialog"]')));
    assert.equal(await $('aside[role="dialog"] [aria-label="Notlara kaydet"]').isExisting(), false);
    await until('page narrowed beside the panel', besidePanel);
    // No model is set up here: the question is answered by looking through the page itself.
    await $('aside[role="dialog"] input[aria-label="Bu sayfaya soru sor…"]').setValue('izleyici isteği engellendi mi\n');
    await until('an answer from the page', async () => /Yerel model yok|Yerel model yanıtı/.test(await text('aside[role="dialog"] [role="log"]')), { timeout: 30000 });
    await shot('09-summary');
    await $('[aria-label="Paneli kapat"]').click();
    await until('pages visible again', someVisible);
  });

  it('Alt+R pressed in a page opens the reading view over it, and closing gives the page back', async () => {
    // The split view of the earlier test is still on: only the front half is covered.
    const before = await visiblePanes();
    await paneKey(before[0].label, 'r', 0x52, { alt: true });
    await $('[data-testid="reader"] article').waitForDisplayed({ timeout: 15000 });
    await until('the front page is hidden behind it', async () => (await visiblePanes()).length === before.length - 1);
    assert.ok((await text('[data-testid="reader"] article')).trim().length > 20, 'the page text is there');
    await shot('09b-reader');
    await $('[aria-label="Okuma görünümünü kapat"]').click();
    await until('the page is back', async () => (await visiblePanes()).length === before.length);
  });

  it('resting on a tab shows its card over a picture of the page', async () => {
    await $('[role="tab"][aria-selected="true"]').moveTo();
    await $('[role="tooltip"]').waitForDisplayed({ timeout: 8000 });
    await until('the page gave way to its picture', async () => (await visiblePanes()).length === 0);
    assert.match(await $('[data-testid="native-pane"] img').getAttribute('src'), /^data:image\/png;base64,iVBOR/);
    await shot('09c-hover-card');
    await $('[data-testid="browser"] input').moveTo();
    await until('pages visible again', someVisible);
    assert.equal(await $('[role="tooltip"]').isExisting(), false);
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
    assert.ok(await $('[aria-label="Pencereyi kapat"]').isDisplayed(), 'the panic screen can be closed like any window');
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
    await paneKey(p.label, 'X', 88, { ctrl: true, shift: true });
    await $('[data-testid="ghost-decoy"]').waitForDisplayed({ timeout: 8000 });
    await until('no native page left', async () => (await panes()).length === 0);
  });

  it('a script-made key event inside a page cannot drive the browser', async () => {
    await session.browser.keys(['Control', 'Shift', 'x']);
    await $('[data-testid="ghost-decoy"]').waitForDisplayed({ reverse: true, timeout: 5000 });
    const page = await until('pages recreated', async () => (await visiblePanes())[0], { timeout: 60000, interval: 500 });
    await evalInPane(page.label, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'X', ctrlKey: true, shiftKey: true, bubbles: true }))`);
    await sleep(1200);
    assert.equal(await $('[data-testid="ghost-decoy"]').isExisting(), false, 'an untrusted event must be ignored');
  });
});

describe('KUZGUN desktop — shield, privacy and browser features (local site)', function () {
  let site;
  const local = async () => (await visiblePanes()).find((v) => v.url.startsWith(site.url));

  before(async () => {
    site = await startSite();
  });
  after(async () => {
    await site.close();
  });

  it('blocks a tracking request before it reaches the network', async () => {
    const before = await text('[aria-label="Durum özeti"]');
    await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    await typeAddress(site.url);
    await until('local page loaded', async () => (await local())?.title === 'Kuzgun Test Sayfası', { timeout: 30000, interval: 300 });
    await until('allowed script requested', () => site.count('/ok.js') > 0);
    await sleep(1000);
    assert.equal(site.count('/pagead/js/adsbygoogle.js'), 0, 'the blocked script must never reach the server');
    await until('status bar counter moved', async () => (await text('[aria-label="Durum özeti"]')) !== before);
  });

  it('does not send third-party cookies', async () => {
    await until('third-party frame called back', () => site.count('/echo') > 0);
    const echo = site.hits.find((h) => h.path === '/echo');
    assert.equal(echo.host, 'localhost');
    assert.equal(echo.cookie, '', `third-party cookie was sent: ${echo.cookie}`);
  });

  it('the shield card lists the blocked tracker and can switch the shield off for this site', async () => {
    await $('[aria-label="Kalkan denetimi"]').click();
    await until('pages hidden', allHidden);
    const card = '[role="dialog"][aria-label="Kalkan denetimi"]';
    await $(card).waitForDisplayed({ timeout: 5000 });
    assert.match(await text(card), /127\.0\.0\.1/);
    assert.match(await text(card), /Korunuyorsunuz/);
    await shot('11-shield-card');

    await $(`${card} [role="switch"]`).click(); // first switch: this site
    await until('page reloaded with the shield off', () => site.count('/pagead/js/adsbygoogle.js') > 0, { timeout: 15000 });
    assert.match(await $('header').getText(), /Kalkan kapalı/);

    // The card stays open, so switching the shield back on is one more click.
    const reached = site.count('/pagead/js/adsbygoogle.js');
    const loads = site.count('/ok.js');
    await $(`${card} [role="switch"]`).click();
    await until('page reloaded with the shield on', () => site.count('/ok.js') > loads, { timeout: 15000 });
    await sleep(800);
    assert.equal(site.count('/pagead/js/adsbygoogle.js'), reached, 'blocked again');
    await session.browser.keys('Escape');
    await until('page visible', local);
  });

  it('gives web pages an ordinary JavaScript environment (prototypes are not frozen)', async () => {
    await typeAddress(`${site.url}prototype`);
    const page = await until('page ran its script', async () => (await visiblePanes()).find((v) => v.url.endsWith('/prototype') && v.title && v.title !== 'Kuzgun Test Sayfası'), { timeout: 20000 });
    assert.equal(page.title, 'kendi-adresi');
    // The shell's own UI stays hardened.
    assert.equal(await session.browser.execute(() => Object.isFrozen(Object.prototype)), true);
    await typeAddress(site.url);
    await until('back on the test page', async () => (await local())?.title === 'Kuzgun Test Sayfası', { timeout: 20000 });
  });

  it('refuses shell commands called from a web page', async () => {
    const page = (await visiblePanes()).find((v) => v.url.startsWith(site.url));
    await paneRead(
      page.label,
      `(window.__ipc = {}, ['vault_snapshot', 'clipboard_write', 'identity_get', 'downloads_list'].forEach((c) =>
         window.__TAURI_INTERNALS__.invoke(c, { text: 'x' }).then(() => (window.__ipc[c] = 'ALLOWED'), () => (window.__ipc[c] = 'refused'))), true)`,
    );
    const answers = await until('every call answered', async () => {
      const got = await paneRead(page.label, 'window.__ipc');
      return got && Object.keys(got).length === 4 && got;
    });
    assert.deepEqual([...new Set(Object.values(answers))], ['refused'], JSON.stringify(answers));
  });

  it('"Geri" on a freshly opened page never lands on a blank page', async () => {
    await $('[aria-label="Geri"]').click();
    await sleep(1200);
    assert.ok(await local(), 'still on the first page');
  });

  it('refuses popups nobody asked for and opens user-initiated ones as tabs', async () => {
    const count = (await tabNames()).length;
    // Opened by the page itself: evalInPane would count as a user gesture and prove nothing.
    await typeAddress(`${site.url}auto-popup`);
    await until('the page tried to open a window', () => site.count('/tried') > 0, { timeout: 20000 });
    await sleep(1500);
    assert.equal((await tabNames()).length, count, 'an unsolicited popup must not open');
    assert.equal(site.count('/popped'), 0, 'and its address is never requested');

    await typeAddress(site.url);
    const page = await until('back on the test page', async () => {
      const p = await local();
      return p?.title === 'Kuzgun Test Sayfası' ? p : null;
    }, { timeout: 20000 });
    await paneKey(page.label, 'o', 79);
    await until('popup became a tab', async () => (await tabNames()).length === count + 1, { timeout: 10000 });
    await until('popup page loaded', async () => (await visiblePanes()).some((v) => v.url.endsWith('/second')));
    assert.equal((await views()).filter((v) => !/^(main$|pane-)/.test(v.label)).length, 0, 'no extra native window');
  });

  it('shortcuts work while a page has the keyboard', async () => {
    const second = (await visiblePanes()).find((v) => v.url.endsWith('/second'));
    await paneKey(second.label, 'w', 87, { ctrl: true });
    await until('tab closed by Ctrl+W from the page', async () => !(await panes()).some((v) => v.label === second.label));

    const page = await until('back on the first page', local);
    await paneKey(page.label, 'k', 75, { ctrl: true });
    // The palette floats in a window of its own: the page behind it stays on screen.
    await until('palette open in the popup', async () => {
      if (!(await views()).some((v) => v.label === 'popup')) return false;
      try {
        return await popupRead("!!document.querySelector('[role=combobox]')");
      } catch {
        return false;
      }
    });
    assert.ok(await someVisible(), 'the page stays visible under the palette');
    await popupRead("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true");
    await until('the palette is gone', async () => !(await views()).some((v) => v.label === 'popup'));
    assert.ok(await someVisible());

    const count = (await tabNames()).length;
    await paneKey((await local()).label, 't', 84, { ctrl: true });
    await until('new tab from the page', async () => (await tabNames()).length === count + 1);
    const focused = await until('keyboard moved to the search of the new tab', () => session.browser.execute(() => document.activeElement?.id === 'home-search'));
    assert.ok(focused);
  });

  it('suggests from local history while typing, over the hidden page', async () => {
    await $('#address-bar').setValue('kuzgun test');
    const list = '[role="listbox"][aria-label="Adres önerileri"]';
    await $(list).waitForDisplayed({ timeout: 5000 });
    assert.match(await text(list), /Kuzgun Test Sayfası/);
    await shot('13-suggestions');
    const loads = site.count('/ok.js');
    await session.browser.keys(['ArrowDown', 'Enter']);
    // The page is already open in another tab, so the suggestion switches to it.
    await until('switched to the open tab', local, { timeout: 20000 });
    assert.equal(site.count('/ok.js'), loads, 'switching does not load anything');

    // Entering the address on screen loads it again and keeps the real title.
    await typeAddress(site.url);
    await until('page loaded again', () => site.count('/ok.js') > loads, { timeout: 20000 });
    await sleep(1000);
    assert.ok((await tabNames()).includes('Kuzgun Test Sayfası'), `titles: ${await tabNames()}`);
  });

  it('saves a bookmark with the star and shows it in the drawer', async () => {
    await $('[aria-label="Yer imi ekle"]').click();
    await $('[aria-label="Yer imini düzenle"]').waitForExist({ timeout: 5000 });
    await tool('Yer imleri');
    await until('page stays visible beside the panel', besidePanel);
    assert.match(await text('aside[role="dialog"]'), /Kuzgun Test Sayfası/);
    await shot('14-bookmarks');
    await $('[aria-label="Paneli kapat"]').click();
    await until('pages visible again', someVisible);
  });

  it('keeps a download in the session cache until the user saves it', async () => {
    const page = await local();
    const loads = site.count('/ok.js');
    await evalInPane(page.label, `location.href = '/file'`);
    await $('[data-testid="download-badge"]').waitForExist({ timeout: 15000 });
    await sleep(500);
    assert.equal(await $('[data-testid="error-page"]').isExisting(), false, 'a download is not a load error');
    assert.ok((await tabNames()).includes('Kuzgun Test Sayfası'), `the tab keeps its title: ${await tabNames()}`);

    await $('[aria-label^="İndirmeler"]').click();
    const drawer = '[data-testid="downloads-page"]';
    await until('download finished', async () => /Geçici \(kapanınca silinir\)/.test(await text(drawer)), { timeout: 15000 });
    const saved = join(RUN, 'KuzgunData', 'Downloads', 'kuzgun-rapor.txt');
    assert.equal(existsSync(saved), false, 'nothing is written to the download folder on its own');
    await shot('15-downloads');
    await $('button=Kaydet').click();
    await until('file saved', () => existsSync(saved), { timeout: 10000 });
    assert.equal(readFileSync(saved, 'utf8'), FILE_BODY);
    await closeOwnPage('downloads-page');
    await until('page visible again', local);
    await sleep(1000);
    assert.equal(site.count('/ok.js'), loads, 'a download never reloads the page underneath');
  });

  it('shows a Turkish error page, with the native page hidden', async () => {
    await typeAddress('http://yok.invalid/');
    await $('[data-testid="error-page"]').waitForDisplayed({ timeout: 30000 });
    assert.match(await text('[data-testid="error-page"]'), /Sunucu bulunamadı/);
    assert.equal((await visiblePanes()).length, 0);
    await shot('16-error');
    await typeAddress(site.url);
    await until('page back', local, { timeout: 20000 });
  });

  it('pins and labels tabs, and putting one to sleep frees its webview', async () => {
    // The offline group starts with an empty first tab. Give it a real
    // document before testing disposal, independently of the YouTube test.
    const first = (await $$('[role="tab"]'))[0];
    const target = 'pane-' + await first.getAttribute('data-tab');
    if (!(await panes()).some((p) => p.label === target)) {
      await first.click();
      const url = site.url + 'second?pin';
      await typeAddress(url);
      await until('first tab loaded', async () => (await visiblePanes()).some((p) => p.label === target && p.url === url));
      await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
      await typeAddress(site.url);
      await until('foreground page loaded', local);
    }
    assert.ok((await panes()).some((p) => p.label === target && !p.visible), 'a live background page is required');
    const live = (await panes()).length;
    await tabMenu(0, 'Sekmeyi uyut');
    await until('webview discarded', async () => (await panes()).length === live - 1);
    assert.ok(!(await panes()).some((p) => p.label === target), 'the intended page was released');
    assert.match((await tabNames())[0], /uyuyor/);
    await tabMenu(0, 'Etiket', 'Etiket: İş');
    await tabMenu(0, 'Sekmeyi sabitle');
    assert.match((await tabNames())[0], /sabitlenmiş, İş etiketi, uyuyor/);
    await shot('17-tabs');
  });

  it('the tray icon opens a tab and locks the vault', async () => {
    const before = (await tabNames()).length;
    await invoke('e2e_tray', { id: 'new-tab' });
    await until('the tray tab', async () => (await tabNames()).length === before + 1);

    await sleep(1500);
    await invoke('e2e_tray', { id: 'lock' });
    const password = await $('//label[normalize-space()="Ana parola"]/..//input');
    await password.waitForDisplayed({ timeout: 10000 });
    await until('all page webviews closed', async () => (await panes()).length === 0);
    await password.setValue(PASSWORD);
    await $('button=Kasayı aç').click();
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 90000 });
    await $('button=Devam et').waitForDisplayed({ timeout: 5000 });
    await $('button=Devam et').click();
    await until('restored tab loads', someVisible, { timeout: 60000, interval: 500 });
  });

  it('low memory puts background tabs to sleep and frees their pages', async () => {
    await typeAddress(site.url);
    await until('a page in front', someVisible, { timeout: 30000 });
    await invoke('e2e_tray', { id: 'new-tab' });
    await typeAddress(`${site.url}prototype`);
    await until('two pages alive', async () => (await panes()).length >= 2, { timeout: 30000 });
    await invoke('e2e_pressure');
    await until('only the page on screen is left', async () => (await panes()).length === 1);
  });

  it('locking closes every page; unlocking offers the previous session', async () => {
    await sleep(1500); // history and session are written shortly after a change
    await $('[aria-label="Kasayı kilitle"]').click();
    const password = await $('//label[normalize-space()="Ana parola"]/..//input');
    await password.waitForDisplayed({ timeout: 10000 });
    await until('all page webviews closed', async () => (await panes()).length === 0);
    assert.deepEqual((await views()).map((x) => x.label), ['main']);
    assert.ok(await $('[aria-label="Pencereyi kapat"]').isDisplayed(), 'the lock screen can be closed');

    await password.setValue(PASSWORD);
    await $('button=Kasayı aç').click();
    await $('[data-testid="browser"]').waitForDisplayed({ timeout: 90000 });
    assert.match((await tabNames())[0], /sabitlenmiş, İş etiketi/, 'the pinned tab came back on its own');
    await $('button=Devam et').waitForDisplayed({ timeout: 5000 });
    await shot('18-restore');
    await $('button=Devam et').click();
    await until('restored tab loads', someVisible, { timeout: 60000, interval: 500 });
  });

  it('"Oturumu temizle" closes every tab and empties the download list', async () => {
    await $('[aria-label="Oturumu temizle"]').click();
    await until('pages hidden behind the dialog', allHidden);
    await shot('19-clear-session');
    await $('button=Temizle').click();
    await until('one blank tab left', async () => (await tabNames()).join('|') === 'Yeni sekme', { timeout: 15000 });
    await until('no native page left', async () => (await panes()).length === 0);
    await $('[aria-label^="İndirmeler"]').click();
    await until('download list empty', async () => /indirme yok/.test(await text('[data-testid="downloads-page"]')));
    await closeOwnPage('downloads-page');
    assert.ok(existsSync(join(RUN, 'KuzgunData', 'Downloads', 'kuzgun-rapor.txt')), 'saved files are the user’s');
  });

  describe('page lifecycle regressions', function () {
    this.timeout(150000);
    const fresh = async () => {
      await $('[aria-label="Oturumu temizle"]').click();
      await $('button=Temizle').click();
      await until('one blank tab without native pages', async () =>
        (await tabNames()).join('|') === 'Yeni sekme' && !(await panes()).length);
    };
    beforeEach(fresh);
    after(fresh);

    async function expectDocument(url, title) {
      await until('selected tab, native view and document agree', async () => {
        const visible = await visiblePanes();
        const tab = await $('[role="tab"][aria-selected="true"]').getAttribute('data-tab');
        return visible.length === 1 && visible[0].label === 'pane-' + tab &&
          visible[0].url === url && visible[0].title === title;
      });
    }

    it('keeps the selected document at 32, 33 and 100 tabs, including after closing it', async () => {
      const add = async (n) => {
        await session.browser.execute((count) => {
          for (let i = 0; i < count; ++i) document.querySelector('[aria-label="Yeni sekme"]:not([role="tab"])').click();
        }, n);
      };
      await add(31);
      await until('32 tabs', async () => (await tabNames()).length === 32);
      await typeAddress(site.url);
      await expectDocument(site.url, 'Kuzgun Test Sayfası');
      const before = site.count('/second');
      await add(1);
      await until('33rd tab is blank and the old document is hidden', async () =>
        (await tabNames()).length === 33 && await allHidden());
      await typeAddress(site.url + 'second');
      await expectDocument(site.url + 'second', 'İkinci Sayfa');
      assert.equal(site.count('/second'), before + 1);
      await add(67);
      await until('100 tabs, old document hidden', async () => (await tabNames()).length === 100 && await allHidden());
      await typeAddress(site.url + 'second?n=100');
      await expectDocument(site.url + 'second?n=100', 'İkinci Sayfa');
      await paneKey((await visiblePanes())[0].label, 'w', 87, { ctrl: true });
      await until('100th page released', async () => (await tabNames()).length === 99 && (await panes()).length === 2 && await allHidden());
      await session.browser.execute(() => document.querySelectorAll('[role=tab]')[32].click());
      await expectDocument(site.url + 'second', 'İkinci Sayfa');
      assert.equal(site.count('/second'), before + 2, 'switching to a live page must not reload it');
    });

    it('keeps 24 real webviews when the 25th page displaces a tab and the user wakes it', async () => {
      for (let i = 0; i < 25; i++) {
        if (i) await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
        const url = site.url + 'second?n=' + i;
        await typeAddress(url);
        await expectDocument(url, 'İkinci Sayfa');
      }
      assert.equal((await panes()).length, 24);
      const sleeping = (await tabNames()).findIndex((t) => t.includes('uyuyor'));
      assert.ok(sleeping >= 0);
      await session.browser.execute((i) => document.querySelectorAll('[role=tab]')[i].click(), sleeping);
      await expectDocument(site.url + 'second?n=' + sleeping, 'İkinci Sayfa');
      assert.equal((await panes()).length, 24);
      assert.equal((await tabNames()).filter((t) => t.includes('uyuyor')).length, 1);
    });

    it('shows a real truncated transfer in the toolbar and the download page', async () => {
      await typeAddress(site.url + 'second');
      await expectDocument(site.url + 'second', 'İkinci Sayfa');
      await evalInPane((await visiblePanes())[0].label, "location.href = '/broken-file'");
      const cut = await until('engine reports a failed or resumable transfer', async () =>
        (await invoke('downloads_list')).find((d) => d.file_name === 'interrupted.txt' && ['failed', 'interrupted'].includes(d.state)),
        { timeout: 60000 });
      assert.ok(cut.received < cut.total);
      await until('problem count visible', async () => (await text('[data-testid="download-badge"]')) === '!1');
      await $('[aria-label^="İndirmeler"]').click();
      await until('transfer has its own status', async () => /Yarıda kaldı|Başarısız/.test(await text('[data-testid="downloads-page"]')));
      await closeOwnPage('downloads-page');
    });

    it('cancels an active transfer without saving it or counting it as an error', async () => {
      await typeAddress(site.url + 'second');
      await expectDocument(site.url + 'second', 'İkinci Sayfa');
      await evalInPane((await visiblePanes())[0].label, "location.href = '/ranged'");
      const active = await until('partial download', async () =>
        (await invoke('downloads_list')).find((d) => d.file_name === 'parcali.bin' && d.state === 'active' && d.received > 0));
      assert.ok(active.received < active.total);
      await $('[aria-label^="İndirmeler"]').click();
      const row = '//li[.//p[@title="parcali.bin"]]';
      await $(row + '//button[normalize-space()="İptal"]').click();
      const stopped = await until('engine reports cancellation', async () =>
        (await invoke('downloads_list')).find((d) => d.id === active.id && d.state === 'cancelled'));
      assert.ok(stopped.received < stopped.total);
      await until('the cancelled row and badge agree', async () =>
        (await $(row).getText()).includes('İptal edildi') && !(await $('[data-testid="download-badge"]').isExisting()));
      assert.equal(existsSync(join(RUN, 'KuzgunData', 'Downloads', active.file_name)), false);
      await closeOwnPage('downloads-page');
      await expectDocument(site.url + 'second', 'İkinci Sayfa');
    });
  });
});
