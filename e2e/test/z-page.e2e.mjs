// The in-page tools on the real app, driven with real mouse and keyboard input.
// Runs last: the vault exists and is unlocked.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PICK_DIR } from './hooks.mjs';
import { findSetting, besidePanel, invoke, paneKey, paneRead, session, shot, sleep, text, tool, typeAddress, until, visiblePanes, closeSettings } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (sel) => session.browser.$(sel);
const WALLET = '0x52908400098527886E0F7030069857D2E4169EE7';
const THIEF = '0x8617E340B3D01FA5F11F306F4090FD50E238070D';
const toast = () => text('[aria-live="polite"]');
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 10000 });
  await el.click();
};
const closePanel = async () => {
  await click('[aria-label="Paneli kapat"]');
  await $('aside[role="dialog"]').waitForExist({ reverse: true, timeout: 5000 });
};
const toggle = (label) => click(`//aside//div[normalize-space(text())="${label}"]/../../button[@role="switch"]`);
const choose = async (label, value) => {
  const select = await $(`//aside//label[contains(normalize-space(.),"${label}")]//select`);
  await select.waitForExist({ timeout: 10000 });
  await select.selectByAttribute('value', String(value));
};

let site;
const onPage = (path, title) =>
  until(`${path} loaded`, async () => (await visiblePanes()).find((v) => v.url.includes(path) && v.title === title), {
    timeout: 30000,
    interval: 300,
  });
const openTab = async (path, title) => {
  await click('[aria-label="Yeni sekme"]:not([role="tab"])');
  await typeAddress(`${site.url}${path.slice(1)}`);
  return onPage(path, title);
};
const cdp = (label, method, params) => invoke('e2e_pane_cdp', { id: label.replace(/^pane-/, ''), method, params });
const mouse = (label, type, { x, y }, more = {}) => cdp(label, 'Input.dispatchMouseEvent', { type, x, y, ...more });
const tap = async (label, point, button = 'left') => {
  await mouse(label, 'mouseMoved', point);
  await mouse(label, 'mousePressed', point, { button, clickCount: 1 });
  await mouse(label, 'mouseReleased', point, { button, clickCount: 1 });
};
/** A right-button drag from the middle of the page. */
const gesture = async (label, dx, dy) => {
  const from = { x: 500, y: 300 };
  await mouse(label, 'mousePressed', from, { button: 'right', buttons: 2, clickCount: 1 });
  await mouse(label, 'mouseMoved', { x: from.x + dx / 2, y: from.y + dy / 2 }, { button: 'right', buttons: 2 });
  await mouse(label, 'mouseReleased', { x: from.x + dx, y: from.y + dy }, { button: 'right', clickCount: 1 });
};
const centre = (label, selector) =>
  paneRead(label, `(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
const count = (label, selector) => paneRead(label, `document.querySelectorAll(${JSON.stringify(selector)}).length`);
const reload = async (page) => {
  await paneRead(page.label, 'window.__old = 1');
  await click('[aria-label="Yenile"]');
  await until('reloaded', async () => (await paneRead(page.label, '!window.__old && document.readyState === "complete"')) === true);
};

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — page tools', function () {
  let page;

  it('lists the headings on the left edge and offers reading aids beside the page', async () => {
    page = await openTab('/makale', 'Uzun Makale');
    await tool('Sayfa araçları');
    await toggle('İçindekiler');
    await until('contents listed', async () => (await count(page.label, '[data-kz-toc] button')) === 3);
    await until('page beside the panel', besidePanel);
    await shot('50-page-tools');
    const item = await paneRead(page.label, `(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))([...document.querySelectorAll('[data-kz-toc] button')].at(-1).getBoundingClientRect())`);
    await tap(page.label, item);
    await until('scrolled to the heading', async () => (await paneRead(page.label, 'scrollY')) > 500);
    await toggle('İçindekiler');
    await until('contents closed', async () => (await count(page.label, '[data-kz-toc]')) === 0);
    await paneRead(page.label, 'scrollTo(0, 0)');

    const shades = () => paneRead(page.label, `[...document.documentElement.children].filter((d) => d.tagName === 'DIV' && d.style.pointerEvents === 'none').length`);
    await toggle('Sinema perdesi');
    await until('cinema', async () => (await shades()) === 4);
    await shot('51-cinema');
    await toggle('Sinema perdesi');
    await toggle('Okuma perdesi');
    await until('curtain', async () => (await shades()) === 2);
    await mouse(page.label, 'mouseMoved', await centre(page.label, 'article p'));
    await until('curtain follows', async () => (await paneRead(page.label, `[...document.documentElement.children].some((d) => parseFloat(d.style.height) > 0)`)) === true);
    await toggle('Okuma perdesi');
    await toggle('Kaydırma çizgileri');
    await until('scroll radar', async () => (await paneRead(page.label, `[...document.documentElement.children].some((d) => d.style.width === '12px' && d.children.length === 3)`)) === true);
    await toggle('Kaydırma çizgileri');
  });

  it('remembers the text size of a site, also after a reload', async () => {
    const zoom = () => paneRead(page.label, 'getComputedStyle(document.body).zoom');
    await choose('Yazı boyutu', 125);
    await until('larger text', async () => (await zoom()) === '1.25');
    await reload(page);
    await until('still larger', async () => (await zoom()) === '1.25');
    await choose('Yazı boyutu', 0);
    await until('back to the site size', async () => (await zoom()) === '1');
  });

  it('saves a clean PDF of the page', async () => {
    for (const name of existsSync(PICK_DIR) ? readdirSync(PICK_DIR) : []) if (name.endsWith('.pdf')) rmSync(join(PICK_DIR, name));
    await click('button=Temiz PDF kaydet');
    await until('saved notice', async () => /PDF kaydedildi/.test(await toast()), { timeout: 60000 });
    const pdf = readFileSync(join(PICK_DIR, 'Uzun Makale.pdf'));
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.equal(await count(page.label, '[data-kz-hide-print]'), 0, 'the page is left as it was');
    await closePanel();
  });

  it('hides the right-clicked box for good and can bring it back', async () => {
    const shown = () => paneRead(page.label, `getComputedStyle(document.querySelector('#duvar')).display`);
    await tap(page.label, await centre(page.label, '#duvar'), 'right');
    await until('menu entry added', async () => (await invoke('e2e_menu')).includes('Bu öğeyi kalıcı gizle'));
    await invoke('e2e_menu_pick', { id: page.label.replace(/^pane-/, ''), action: 'hide' });
    await until('hidden', async () => (await shown()) === 'none');
    await reload(page);
    assert.equal(await shown(), 'none', 'still hidden after a reload');
    await tool('Sayfa araçları');
    await click('[aria-label="1. gizli öğeyi geri getir"]');
    await until('visible again', async () => (await shown()) !== 'none');
    await closePanel();
  });

  it('follows a link by typing its letter', async () => {
    await paneKey(page.label, 'f', 70);
    await until('letters shown', async () => (await count(page.label, '[data-kz-hint]')) > 0);
    await shot('52-link-letters');
    const code = await paneRead(
      page.label,
      `(() => { const a = document.querySelector('#hedef').getBoundingClientRect();
        return [...document.querySelectorAll('[data-kz-hint]')].find((t) => Math.abs(t.getBoundingClientRect().left - a.left) < 2 && Math.abs(t.getBoundingClientRect().top - a.top) < 2).dataset.kzHint; })()`,
    );
    for (const key of code) await paneKey(page.label, key, key.toUpperCase().charCodeAt(0));
    await onPage('/hedef', 'Hedef Yazısı');
  });

  it('goes back and forward by dragging with the right button', async () => {
    await gesture(page.label, -220, 0);
    await onPage('/makale', 'Uzun Makale');
    await sleep(500);
    await gesture(page.label, 220, 0);
    await onPage('/hedef', 'Hedef Yazısı');
    await sleep(500);
    await gesture(page.label, -220, 0);
    await onPage('/makale', 'Uzun Makale');
  });

  it('previews a link while Alt is held', async () => {
    await sleep(500);
    await paneRead(page.label, 'scrollTo(0, 0)');
    await mouse(page.label, 'mouseMoved', { x: 5, y: 5 });
    await mouse(page.label, 'mouseMoved', await centre(page.label, '#hedef'), { modifiers: 1 });
    await until('preview bubble', async () => /Hedef Yazısı/.test((await paneRead(page.label, `document.querySelector('[data-kz-bubble]')?.textContent ?? ''`)) ?? ''), { timeout: 15000 });
    await shot('53-link-preview');
    assert.ok(page.url.includes('/makale') || (await visiblePanes())[0].url.includes('/makale'), 'the page itself did not move');
  });

  it('puts half-written text back after a reload and after reopening the tab', async () => {
    const value = (selector) => paneRead(page.label, `document.querySelector('${selector}').value`);
    await tap(page.label, await centre(page.label, '#ad'));
    await cdp(page.label, 'Input.insertText', { text: 'yarım kalan not' });
    await tap(page.label, await centre(page.label, '#gizli'));
    await cdp(page.label, 'Input.insertText', { text: 'cok-gizli' });
    await sleep(1200);
    await reload(page);
    await until('text restored', async () => (await value('#ad')) === 'yarım kalan not');
    assert.equal(await value('#gizli'), '', 'passwords are never kept');

    await paneKey(page.label, 'w', 87, { ctrl: true });
    await until('tab closed', async () => !(await visiblePanes()).some((v) => v.url.includes('/makale')));
    await session.browser.keys(['Control', 'Shift', 't']);
    page = await onPage('/makale', 'Uzun Makale');
    await until('text restored in the reopened tab', async () => (await value('#ad')) === 'yarım kalan not');
  });

  it('puts a copied wallet address back when something swaps it', async () => {
    // It failed twice in some hundreds of runs, and nobody could tell whether the page had copied at all: that is asked first now.
    const began = Date.now();
    await cdp(page.label, 'Runtime.evaluate', {
      expression: `addEventListener('copy', (e) => { window.sawCopy = [e.isTrusted, document.activeElement?.id, String(getSelection()).length, performance.timeOrigin]; }, { once: true, capture: true });
        document.querySelector('#cuzdan').select(); window.copied = document.execCommand('copy')`,
      userGesture: true,
    });
    const saw = await paneRead(page.label, 'JSON.stringify([window.copied, window.sawCopy, performance.timeOrigin, document.hasFocus()])');
    assert.ok(JSON.parse(saw)[0] && JSON.parse(saw)[1]?.[0], `the page did not copy, so there was nothing to guard: ${saw}`);
    await sleep(300);
    await invoke('e2e_set_clipboard', { text: THIEF });
    const took = Date.now() - began; // the guard watches for about four seconds
    await until('warning', async () => /geri kondu/.test(await toast()), { timeout: 10000 }).catch(async (e) => {
      throw new Error(`${e.message}; the clipboard ${(await invoke('e2e_clipboard')) === WALLET ? 'was put back without a notice' : 'was not put back'}; swapped after ${took} ms; the page: ${saw}`);
    });
    assert.equal(await invoke('e2e_clipboard'), WALLET);
    // Such a program sees our copy as well and swaps it again.
    await invoke('e2e_set_clipboard', { text: THIEF });
    await until('put back again', async () => (await invoke('e2e_clipboard')) === WALLET, { timeout: 5000 });
  });

  it('marks what was added since the last visit', async () => {
    const news = await openTab('/haber', 'Haberler');
    await sleep(1500);
    assert.equal(await count(news.label, '[data-kz-new]'), 0, 'nothing to compare with yet');
    await reload(news);
    await until('new item marked', async () => (await count(news.label, '[data-kz-new]')) === 1);
    await shot('54-new-since-last-visit');
  });

  it('warms the light over open pages at once', async () => {
    const warmth = async (value) => {
      const select = await findSetting('//section[@data-testid="settings"]//label[contains(normalize-space(.),"Göz dinlendirme")]//select');
      await select.waitForExist({ timeout: 10000 });
      await select.selectByAttribute('value', String(value));
    };
    const news = (await visiblePanes())[0];
    await tool('Ayarlar');
    await warmth(22);
    await until('warm layer', async () => (await count(news.label, '[data-kz-warm]')) === 1);
    await warmth(0);
    await until('layer gone', async () => (await count(news.label, '[data-kz-warm]')) === 0);
    await closeSettings();
    assert.equal((await text('[role="alert"]')) ?? '', '');
  });
});
