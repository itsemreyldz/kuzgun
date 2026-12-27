// The everyday protections and comforts on the real app. Runs last: the vault
// exists and is unlocked.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unlock } from './hooks.mjs';
import { findSetting, evalInPane, invoke, paneKey, paneRead, session, shot, sleep, tabMenu, text, tool, typeAddress, until, visiblePanes, closeSettings, settingSwitch, toggleSetting, pickInPopup, beforeMenu } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (sel) => session.browser.$(sel);
const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const DECOY = 'Pm3?kQv-8Ns#Jd2wTf6';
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
const paneId = (label) => label.replace(/^pane-/, '');
const activeIndex = () => session.browser.execute(() => [...document.querySelectorAll('[role="tab"]')].findIndex((t) => t.getAttribute('aria-selected') === 'true'));
/** Size of the window's content in physical pixels. */
const inner = () => session.browser.execute(() => ({ w: window.innerWidth * devicePixelRatio, h: window.innerHeight * devicePixelRatio }));

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — address protections', function () {
  it('removes tracking identifiers before the request is made', async () => {
    await click('[aria-label="Yeni sekme"]:not([role="tab"])');
    await typeAddress(`${site.url}?utm_source=mail&id=7&fbclid=abc`);
    const page = await onPage('id=7', 'Kuzgun Test Sayfası');
    assert.equal(page.url, `${site.url}?id=7`);
    await until('address bar follows', async () => (await $('#address-bar').getValue()) === `${site.url}?id=7`);
  });

  it('stops an imitation address with a full warning and lets the user decide', async () => {
    await typeAddress('http://paypal.com.hesap-kontrol.invalid/');
    await $('[data-testid="lookalike-page"]').waitForDisplayed({ timeout: 15000 });
    assert.match(await text('[data-testid="lookalike-page"]'), /paypal\.com/);
    assert.deepEqual((await invoke('e2e_views')).filter((v) => /hesap-kontrol/.test(v.url)), [], 'nothing was loaded');
    // The page that was there goes a few frames after the warning is drawn.
    await until('the page before it is gone', async () => (await visiblePanes()).length === 0, { timeout: 2000, interval: 50 });
    await shot('40-lookalike');
    await click('button=Riski anlıyorum, yine de aç');
    // The reserved test domain does not resolve, which proves the request was now made.
    await $('[data-testid="error-page"]').waitForDisplayed({ timeout: 30000 });
    assert.match(await text('[data-testid="error-page"]'), /Sunucu bulunamadı/);
  });

  it('refuses a program disguised as a document', async () => {
    await typeAddress(site.url);
    const page = await onPage('/', 'Kuzgun Test Sayfası');
    const before = (await invoke('downloads_list')).length;
    await evalInPane(page.label, `location.href = '/aldatici'`);
    await until('refusal notice', async () => /Tehlikeli dosya engellendi/.test(await toast()), { timeout: 10000 });
    assert.equal((await invoke('downloads_list')).length, before);
    await onPage('/', 'Kuzgun Test Sayfası');
  });
});

describe('KUZGUN desktop — tab sound', function () {
  it('shows which tab is playing and mutes that page in the engine', async () => {
    const page = await openTab('/ses', 'Ses Sayfası');
    // Sound needs a real key press on the page, as it does for a user.
    await paneKey(page.label, 'a', 65);
    await until('the page is playing', () => paneRead(page.label, `!document.getElementById('tone').paused`), { timeout: 10000 });
    await until('speaker on the tab', () => $('[aria-label="Ses Sayfası: sessize al"]').isExisting(), { timeout: 15000 });
    assert.equal(await invoke('e2e_pane_muted', { id: paneId(page.label) }), false);
    assert.equal(await paneRead(page.label, `typeof window.__kzVolume`), 'function');
    await click('[aria-label="Ses Sayfası: sessize al"]');
    await until('engine muted', () => invoke('e2e_pane_muted', { id: paneId(page.label) }));
    await click('[aria-label="Ses Sayfası: sesi aç"]');
    await until('engine unmuted', async () => !(await invoke('e2e_pane_muted', { id: paneId(page.label) })));
    await tabMenu(await activeIndex(), 'Sekmeyi kapat');
  });
});

describe('KUZGUN desktop — window layout', function () {
  it('splits the view from the tab menu and leaves it again', async () => {
    await openTab('/light', 'Açık Renkli Sayfa');
    await openTab('/odeme', 'Ödeme Sayfası');
    await tabMenu(await activeIndex(), 'Yan yana aç');
    const two = await until('two pages side by side', async () => {
      const shown = await visiblePanes();
      return shown.length === 2 && shown;
    });
    const [a, b] = two.sort((x, y) => x.x - y.x);
    assert.ok(a.x + a.w <= b.x + 3, 'the two pages do not overlap');
    await shot('41-split');
    await tabMenu(await activeIndex(), 'Bölünmüş görünümden çıkar');
    await until('one page again', async () => (await visiblePanes()).length === 1);
  });

  it('opens Settings as a page of its own, and the site reaches the bottom without a status bar', async () => {
    await tool('Ayarlar');
    await until('settings instead of the site', async () => (await visiblePanes()).length === 0);
    await (await findSetting(settingSwitch('Alt durum çubuğu'))).waitForDisplayed({ timeout: 10000 });
    // It fills the page area, and what is drawn in the middle belongs to it.
    const drawn = await session.browser.execute(() => {
      const page = document.querySelector('[data-testid="settings"]');
      const box = page.getBoundingClientRect();
      return {
        height: box.height / window.innerHeight,
        width: box.width / window.innerWidth,
        middle: page.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
      };
    });
    assert.ok(drawn.height > 0.7 && drawn.width > 0.9 && drawn.middle, JSON.stringify(drawn));
    await sleep(500);
    await shot('42-settings');
    await toggleSetting('Alt durum çubuğu');
    await closeSettings();
    await until('page reaches the bottom edge', async () => {
      const [page] = await visiblePanes();
      const { h } = await inner();
      return page && Math.abs(page.y + page.h - h) <= 3;
    });
    await shot('42-no-status-bar');
    await tool('Ayarlar');
    await findSetting(settingSwitch('Alt durum çubuğu'));
    // Back on, with a second change made before the first one is saved: neither may undo the other.
    await session.browser.executeAsync(
      (bar, group, done) => {
        const flip = (path) => document.evaluate(path, document, null, 9, null).singleNodeValue.click();
        flip(bar);
        queueMicrotask(() =>
          queueMicrotask(() => {
            flip(group);
            done();
          }),
        );
      },
      settingSwitch('Alt durum çubuğu'),
      settingSwitch('Aynı siteyi grupla'),
    );
    await until('both saved', async () => {
      const { settings } = (await invoke('vault_snapshot')).data;
      return settings.show_status_bar && settings.group_tabs;
    });
    await until('the bar is back', () => session.browser.execute(() => !!document.querySelector('[data-testid="browser"] > footer')));
    await toggleSetting('Aynı siteyi grupla');
    await closeSettings();
  });

  it('moves the tabs to a side rail', async () => {
    await tool('Ayarlar');
    await toggleSetting('Dikey sekmeler');
    await closeSettings();
    await until('page right of the rail', async () => {
      const rail = await session.browser.execute(() => document.querySelector('nav[aria-label="Dikey sekmeler"]')?.getBoundingClientRect().right * devicePixelRatio);
      const [page] = await visiblePanes();
      return page && rail && page.x >= rail - 3;
    });
    await shot('43-vertical-tabs');
    await tool('Ayarlar');
    await toggleSetting('Dikey sekmeler');
    await closeSettings();
  });

  it('puts the user’s own picture behind the new tab, encrypted in the vault', async () => {
    await session.browser.keys(['Control', 't']);
    await click('//button[@aria-label="Sayfayı düzenle"]');
    const picture = await session.browser.execute(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 1500 });
      const pen = canvas.getContext('2d');
      pen.fillStyle = '#103A8C';
      pen.fillRect(0, 0, 3000, 1500);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const { data_dir } = await invoke('app_info');
    const file = join(data_dir, 'test-duvar.png');
    writeFileSync(file, Buffer.from(picture, 'base64'));
    const backdrop = () => session.browser.execute(() => document.querySelector('[data-testid="start-page"] > [data-testid="backdrop"] > div')?.style.backgroundImage ?? '');
    await (await $('input[aria-label="Kendi resmini seç"]')).addValue(file);
    await until('the picture is worn', async () => (await backdrop()).startsWith('url("blob:'), { timeout: 15000 });
    const { data } = await invoke('vault_snapshot');
    const { id, hue, light } = data.theme.wallpaper;
    assert.equal(id, 'own');
    assert.ok(light < 15 && hue > 240 && hue < 290, `tone: ${hue} ${light}`);
    assert.equal(data.own_wallpaper.key, '', 'the file key stays in the shell');
    const stored = join(data_dir, 'vault', 'blobs', `${data.own_wallpaper.id}.bin`);
    assert.ok(!readFileSync(stored).includes('JFIF'), 'no readable picture on disk');
    await shot('44-own-picture');
    await click('button=Resmi kaldır');
    await until('gone from the page and the disk', async () => (await backdrop()) === '' && !existsSync(stored));
    await session.browser.keys('Escape');
    await session.browser.keys(['Control', 'w']);
  });

  it('switches the whole look with a theme', async () => {
    await tool('Tema Stüdyosu');
    await click('//*[@role="dialog"]//label[normalize-space()="Koyu tema"]');
    await click('//*[@role="dialog"]//label[normalize-space()="Okyanus"]');
    await click('button=Kaydet');
    const background = () => session.browser.execute(() => getComputedStyle(document.body).backgroundColor);
    await until('ocean background', async () => (await background()) === 'rgb(4, 29, 38)');
    await shot('44-ocean');
    await tool('Tema Stüdyosu');
    await click('//*[@role="dialog"]//label[normalize-space()="Grafit"]');
    await click('button=Kaydet');
    await until('graphite background', async () => (await background()) === 'rgb(23, 24, 27)');
  });
});

describe('KUZGUN desktop — address bar answers and the vault', function () {
  it('works out a sum while typing and copies it on click', async () => {
    await $('#address-bar').click();
    await session.browser.execute(() => document.querySelector('#address-bar').select());
    await session.browser.keys([...'1250 * 1.18']);
    const answer = await $('[data-testid="instant-answer"]');
    await answer.waitForDisplayed({ timeout: 5000 });
    assert.match(await answer.getText(), /= 1\.475/);
    await shot('45-instant-answer');
    await answer.click();
    await until('copied', async () => (await invoke('e2e_clipboard')) === '1.475');
    await session.browser.keys('Escape');
  });

  it('fills a payment form from the vault and hides the window from capture meanwhile', async () => {
    await invoke('cards_add', { input: { label: 'Deneme kartı', holder: 'Ada Kuzgun', number: '4111 1111 1111 1111', exp_month: 4, exp_year: 2031 } });
    assert.ok(!JSON.stringify(await invoke('vault_snapshot')).includes('4111111111111111'), 'no card number in the vault view');
    await typeAddress(`${site.url}odeme`);
    const page = await onPage('/odeme', 'Ödeme Sayfası');
    assert.equal(await invoke('e2e_capture_affinity'), 0);
    await beforeMenu();
    await click('[aria-label="KUZGUN başlatıcı"]');
    await pickInPopup('Notlar, kartlar, belgeler');
    await until('window excluded from capture', async () => (await invoke('e2e_capture_affinity')) === 0x11);
    await click('button=Doldur');
    await until('form filled', async () => (await paneRead(page.label, `document.getElementById('number').value`)) === '4111111111111111');
    const filled = await paneRead(page.label, `[holder.value, exp.value, cvv.value]`);
    assert.deepEqual(filled, ['Ada Kuzgun', '04/31', '']);
    await closePanel();
    await until('capture allowed again', async () => (await invoke('e2e_capture_affinity')) === 0);
  });

  it('repairs a broken site from the shield card by relaxing protection for it only', async () => {
    await typeAddress(site.url);
    await onPage('/', 'Kuzgun Test Sayfası');
    await click('[aria-label="Kalkan denetimi"]');
    await click('button=Siteyi onar');
    await until('shield off for this site', async () => /Kalkan kapalı/.test(await text('header')), { timeout: 15000 });
    assert.deepEqual((await invoke('vault_snapshot')).data.shield_exceptions, ['127.0.0.1']);
    await click('[role="dialog"][aria-label="Kalkan denetimi"] [role="switch"]');
    await until('shield on again', async () => $('header [data-protecting="true"]').isExisting(), { timeout: 15000 });
    await session.browser.keys('Escape');
  });

  it('reports weak passwords on request', async () => {
    await beforeMenu();
    await click('[aria-label="KUZGUN başlatıcı"]');
    await pickInPopup('Kasa ve parolalar');
    await click('button=Zayıf ve tekrarlanan parolaları denetle');
    await until('a verdict', async () => /parola yok|zayıf|aynı/.test(await text('aside[role="dialog"] [role="status"]')));
    await closePanel();
  });

  it('reads today’s rates from the central bank (needs the internet)', async () => {
    const rates = await invoke('exchange_rates');
    assert.ok(rates.lira_per.USD > 1 && rates.lira_per.EUR > 1, JSON.stringify(rates));
    assert.equal(rates.lira_per.TRY, 1);
  });

  it('opens an innocent vault with the second password', async () => {
    await invoke('decoy_set', { password: DECOY });
    await click('[aria-label="Kasayı kilitle"]');
    await unlock(DECOY);
    const decoy = (await invoke('vault_snapshot')).data;
    assert.equal(decoy.bookmarks.length, 3);
    assert.equal(decoy.history.length, 0);
    assert.deepEqual(await invoke('cards_list'), []);
    assert.equal(await invoke('decoy_status'), false, 'the decoy does not admit to being one');
    await click('[aria-label="Kasayı kilitle"]');
    await unlock(PASSWORD);
    assert.equal((await invoke('cards_list')).length, 1);
    assert.equal(await invoke('decoy_status'), true);
    await invoke('decoy_remove');
    await sleep(500);
  });
});
