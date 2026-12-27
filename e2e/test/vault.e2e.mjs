// Password manager, serverless device sync and extensions on the real app.
// Runs after tools.e2e.mjs: the vault exists and is unlocked.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLIPBOARD_SECONDS, PICK_DIR, unlock } from './hooks.mjs';
import { besidePanel, invoke, panes, paneRead, session, shot, sleep, text, tool, typeAddress, until, views, visiblePanes, pickInPopup, RUN } from './helpers.mjs';
import { startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const $ = (sel) => session.browser.$(sel);
const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const DRAWER = 'aside[role="dialog"]';
const MODAL = '[role="dialog"][aria-modal="true"]';
const field = (label) => $(`//aside//label[normalize-space()="${label}"]/..//input`);
const toast = () => text('[aria-live="polite"]');
const closeDrawer = async () => {
  await $('[aria-label="Paneli kapat"]').click();
  await $(DRAWER).waitForExist({ reverse: true, timeout: 5000 });
};
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 10000 });
  await el.click();
};

let site;
const onPage = (path, title) =>
  until(`${path} loaded`, async () => (await visiblePanes()).find((v) => v.url.includes(path) && v.title === title), {
    timeout: 30000,
    interval: 300,
  });
/** Open a path of the local site in a new tab. */
const openTab = async (path, title, base = site.url) => {
  await click('[aria-label="Yeni sekme"]:not([role="tab"])');
  await typeAddress(`${base}${path.slice(1)}`);
  return onPage(path, title);
};

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — password manager', function () {
  let secret;
  let page;

  it('adds a login with a generated password, which never reaches the vault view', async () => {
    page = await openTab('/login', 'Giriş Sayfası');
    await click('[aria-label="Parolalar"]');
    await until('page stays visible beside the panel', besidePanel);
    await click('[aria-label="Yeni kayıt"]');
    await field('Ad').setValue('Deneme');
    assert.equal(await field('Adres').getValue(), site.url.slice(0, -1), 'the open site is proposed');
    await field('Kullanıcı adı').setValue('ada');
    await click('button=Güçlü parola üret');
    secret = await until('generated', () => field('Parola').getValue());
    assert.equal(secret.length, 20);
    await shot('30-password-form');
    await click('button=Kaydet');
    await $('[aria-label="Parolayı kopyala: Deneme"]').waitForDisplayed({ timeout: 10000 });

    const snapshot = JSON.stringify(await invoke('vault_snapshot'));
    assert.ok(!snapshot.includes(secret), 'the vault view carries no password');
    const listed = await invoke('passwords_list', { query: '' });
    assert.equal(listed.length, 1);
    assert.ok(!JSON.stringify(listed).includes(secret));
    await shot('31-passwords');
  });

  /** How long a copied secret stays: the setting a new vault leaves at "never". */
  const clipboardClears = async (seconds) => {
    const { data } = await invoke('vault_snapshot');
    await invoke('vault_update_settings', { settings: { ...data.settings, clipboard_clear_secs: seconds } });
  };

  it('copies the password and takes it off the clipboard again', async () => {
    await clipboardClears(30);
    await click('[aria-label="Parolayı kopyala: Deneme"]');
    await until('copied', async () => (await invoke('e2e_clipboard')) === secret);
    assert.match(await toast(), new RegExp(`${CLIPBOARD_SECONDS} sn sonra panodan silinir`));
    await until('cleared', async () => (await invoke('e2e_clipboard')) === '', { timeout: (CLIPBOARD_SECONDS + 6) * 1000 });
  });

  it('leaves the clipboard alone when the user chose that it is never cleared, and says so', async () => {
    await clipboardClears(0);
    await click('[aria-label="Parolayı kopyala: Deneme"]');
    await until('copied', async () => (await invoke('e2e_clipboard')) === secret);
    assert.match(await toast(), /Pano kendiliğinden silinmeyecek/);
    await new Promise((done) => setTimeout(done, (CLIPBOARD_SECONDS + 3) * 1000));
    assert.equal(await invoke('e2e_clipboard'), secret, 'nothing took it off');
    await clipboardClears(30);
  });

  it('fills the page of its own origin on request, and the page cannot ask by itself', async () => {
    assert.equal(await paneRead(page.label, `document.getElementById('p').value`), '', 'nothing is filled unasked');
    await click('[aria-label="Doldur: ada"]');
    await until('page back', async () => (await visiblePanes()).length === 1);
    assert.deepEqual(
      await paneRead(page.label, `[document.getElementById('u').value, document.getElementById('p').value]`),
      ['ada', secret],
    );
    await shot('32-filled');

    await paneRead(
      page.label,
      `(window.__r = '', window.__TAURI_INTERNALS__
          ? window.__TAURI_INTERNALS__.invoke('passwords_list', { query: '' }).then((v) => (window.__r = 'got ' + JSON.stringify(v)), () => (window.__r = 'refused'))
          : (window.__r = 'no ipc'), true)`,
    );
    await sleep(1500);
    assert.match((await paneRead(page.label, `window.__r || 'no answer'`)), /^(refused|no ipc|no answer)$/);
  });

  it('refuses to fill the same server under another name', async () => {
    const other = await openTab('/login', 'Giriş Sayfası', site.url.replace('127.0.0.1', 'localhost'));
    const [{ id }] = await invoke('passwords_list', { query: '' });
    await assert.rejects(invoke('passwords_fill', { pane: other.label.slice(5), id }), /another address/);
    assert.equal(await paneRead(other.label, `document.getElementById('p').value`), '');
  });

  it('saves a typed login only after the user says yes', async () => {
    const here = (await visiblePanes())[0];
    await paneRead(here.label, `(document.getElementById('u').value = 'yeni', document.getElementById('p').value = 'elle-yazilan-1', true)`);
    await click('[aria-label="Parolalar"]');
    await click('button=Bu sayfadaki girişi kaydet');
    await $('button=Kasaya kaydet').waitForDisplayed({ timeout: 10000 });
    assert.equal((await invoke('passwords_list', { query: '' })).length, 1, 'nothing saved yet');
    await click('button=Kasaya kaydet');
    await until('saved', async () => (await invoke('passwords_list', { query: '' })).length === 2);
    await closeDrawer();
  });

  it('returns nothing once the vault is locked', async () => {
    await click('[aria-label="Parolalar"]');
    await click('[aria-label="Parolayı kopyala: Deneme"]');
    await until('copied', async () => (await invoke('e2e_clipboard')) === secret);
    await closeDrawer();
    await click('[aria-label="Kasayı kilitle"]');
    await $('button=Kasayı aç').waitForDisplayed({ timeout: 10000 });
    assert.equal(await invoke('e2e_clipboard'), '', 'locking clears the copied password');
    await assert.rejects(invoke('passwords_list', { query: '' }));
    await unlock(PASSWORD);
    assert.equal((await invoke('passwords_list', { query: '' })).length, 2);
  });
});

describe('KUZGUN desktop — device sync', function () {
  let peer;
  const OTHER = 'Baska-Cihaz-Parolasi-9#x';

  before(async function () {
    this.timeout(120000);
    peer = await startStandalone(OTHER);
    await peer.call('vault_add_bookmark', { title: 'Diğer cihazdan', url: 'https://diger.example/', folder: '' });
    await peer.call('passwords_add', {
      input: { title: 'Telefondaki', url: 'https://telefon.example', username: 'ada', password: 'diger-parola-1', totp_secret: null, notes: '' },
    });
  });
  after(() => peer?.stop());

  it('pairs over the local network with a one-time code', async () => {
    await tool('Cihaz Eşitleme');
    await click('button=Eşleştirme kodu oluştur');
    await $('svg[aria-label="Eşleştirme QR kodu"]').waitForDisplayed({ timeout: 10000 });
    const shown = await text(DRAWER);
    const address = /127\.0\.0\.1:\d+/.exec(shown)[0];
    const code = /[0-9A-Z]{5}(-[0-9A-Z]{5}){3}/.exec(shown)[0];
    await shot('33-sync-offer');

    // The other device finds this one by the name on the screen.
    const name = /KUZGUN-[0-9A-F]{4}/.exec(shown)[0];
    const found = await peer.call('sync_discover');
    assert.equal(found.find((d) => d.name.toUpperCase() === name)?.address, address);

    const report = await peer.call('sync_connect', { target: address, code }).then((r) => r.report);
    assert.equal(report.passwords_added, 2);
    await until('this device reports it', async () => /Eşitlendi\..*1 parola eklendi/.test(await text(`${DRAWER} [role="status"]`)));
    await shot('34-sync-done');

    const mine = await invoke('vault_snapshot');
    assert.ok(mine.data.bookmarks.some((m) => m.url === 'https://diger.example/'));
    const titles = (await invoke('passwords_list', { query: '' })).map((m) => m.title).sort();
    const theirs = (await peer.call('passwords_list', { query: '' })).map((m) => m.title).sort();
    assert.deepEqual(titles, theirs);
    assert.ok(titles.includes('Telefondaki'));
    // The code works once.
    await assert.rejects(peer.call('sync_connect', { target: address, code }));
  });

  it('writes an encrypted package that the other device can open with its code', async () => {
    await invoke('passwords_add', {
      input: { title: 'Pakette', url: 'https://paket.example', username: 'ada', password: 'paket-parolasi-77', totp_secret: null, notes: '' },
    });
    await click('button=Paketi dışa aktar');
    await until('exported', async () => (await text(DRAWER)).includes('Paketin kodu'), { timeout: 30000 });
    const code = /Paketin kodu\s*([0-9A-Z]{5}(-[0-9A-Z]{5}){3})/.exec(await text(DRAWER))[1];
    const path = join(PICK_DIR, 'kuzgun.kuzgun-sync');
    const bytes = readFileSync(path);
    assert.equal(bytes.subarray(0, 8).toString(), 'KZSYNC01');
    for (const plain of ['paket-parolasi-77', 'paket.example', 'Pakette']) assert.ok(!bytes.includes(plain), `${plain} is readable`);

    await assert.rejects(peer.call('sync_import', { path, code: 'AAAAA-AAAAA-AAAAA-AAAAA' }));
    const { report } = await peer.call('sync_import', { path, code });
    assert.equal(report.passwords_added, 1);
    await closeDrawer();
  });
});

describe('KUZGUN desktop — extensions', function () {
  // WebDriver forces one profile on every webview, so these run on a standalone copy, which keeps
  // the browser UI and the pages apart exactly as a user's installation does.
  const NAME = 'KUZGUN Deneme Eklentisi';
  const source = join(RUN, 'extension');
  const clipboard = join(RUN, 'extensions-clipboard.txt');
  const SUPPORT = '//aside//div[normalize-space()="Eklenti desteği"]/../../button[@role="switch"]';
  const ITEM = `//aside//div[normalize-space()="${NAME}"]/../../button[@role="switch"]`;
  const button = (label) => `//button[normalize-space()="${label}"]`;
  let app;

  const views = () => app.call('e2e_views');
  const read = (page, script) => app.call('e2e_pane_read', { id: page.label.replace(/^pane-/, ''), script });
  const seen = (page) => read(page, `({ ...document.documentElement.dataset })`);
  const loaded = (page) => until('content script ran', async () => ((await seen(page)).kzWorker ? seen(page) : null), { timeout: 15000 });
  const goToSecond = async () => {
    await app.type('#address-bar', `${site.url}second`);
    await app.enter();
    return until(
      '/second loaded',
      async () => (await views()).find((v) => v.label.startsWith('pane-') && v.visible && v.url.includes('/second') && v.title === 'İkinci Sayfa'),
      { timeout: 30000, interval: 300 },
    );
  };
  const visit = async (newTab = '[aria-label="Yeni sekme"]:not([role="tab"])') => {
    await app.click(newTab);
    return goToSecond();
  };
  /** A page that has had time to run content scripts, and did not. */
  const untouched = async (page) => {
    await sleep(2000);
    assert.deepEqual(await seen(page), {});
  };
  const openPanel = async () => {
    await app.click('[aria-label="Diğer araçlar"]');
    await pickInPopup('Eklentiler', (script) => app.call('e2e_popup_read', { script }));
    await app.waitFor(SUPPORT);
  };
  const closePanel = async () => {
    await app.click('[aria-label="Paneli kapat"]');
    await until('panel closed', () => app.evaluate(`!document.querySelector('aside[role="dialog"]')`), { timeout: 5000 });
  };
  /** Flip "extension support" and use the panel's own restart button. */
  const flipAndRestart = async () => {
    await openPanel();
    await app.click(SUPPORT);
    await app.restart(() => app.click(button('Şimdi yeniden başlat')));
  };

  before(async () => {
    mkdirSync(source, { recursive: true });
    const file = (name, body) => writeFileSync(join(source, name), body);
    file(
      'manifest.json',
      JSON.stringify({
        manifest_version: 3,
        name: NAME,
        version: '1.0.0',
        description: 'Uçtan uca sınama',
        permissions: ['storage'],
        host_permissions: ['http://127.0.0.1/*'],
        content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['content.js'], run_at: 'document_end' }],
        background: { service_worker: 'worker.js' },
        action: { default_popup: 'popup.html' },
      }),
    );
    file(
      'content.js',
      `chrome.storage.local.get({ runs: 0 }, ({ runs }) => chrome.storage.local.set({ runs: runs + 1 }, () => {
         document.documentElement.dataset.kzRuns = String(runs + 1);
         chrome.runtime.sendMessage('ping', (reply) => { document.documentElement.dataset.kzWorker = reply || 'none'; });
       }));`,
    );
    file('worker.js', `chrome.runtime.onMessage.addListener((m, s, reply) => { if (m === 'ping') reply('pong'); });`);
    file('popup.html', '<!doctype html><meta charset="utf-8"><title>Deneme Penceresi</title><p>pencere</p><script src="popup.js"></script>');
    file(
      'popup.js',
      `chrome.storage.local.get({ runs: 0 }, ({ runs }) => {
         const say = (ipc) => { document.title = 'runs=' + runs + ' ipc=' + ipc; };
         const shell = window.__TAURI_INTERNALS__;
         if (!shell) return say('yok');
         setTimeout(() => document.title.startsWith('runs=') || say('yanitsiz'), 3000);
         shell.invoke('passwords_list', { query: '' }).then(() => say('ACIK'), () => say('reddedildi'));
       });`,
    );
    writeFileSync(join(PICK_DIR, 'pick.txt'), source);
    app = await startStandalone(PASSWORD, {
      name: 'extensions',
      twoRows: true,
      port: 0,
      // A copied secret stays long enough that only the exit itself can take it away.
      env: { KUZGUN_E2E_PICK_DIR: PICK_DIR, KUZGUN_E2E_CLIPBOARD_SECONDS: '600', KUZGUN_E2E_CLIPBOARD_FILE: clipboard },
    });
    await app.restart(); // from the first start to the ordinary lock screen
  });
  after(() => app?.stop());

  it('restarts itself with support switched on, leaving no copied password behind', async () => {
    assert.equal((await app.call('extensions_list')).running, false);
    const id = await app.call('passwords_add', {
      input: { title: 'Pano', url: 'https://pano.example', username: 'ada', password: 'panoda-kalmasin', totp_secret: null, notes: '' },
    });
    const { data } = await app.call('vault_snapshot');
    await app.call('vault_update_settings', { settings: { ...data.settings, clipboard_clear_secs: 30 } });
    await app.call('passwords_copy', { id, field: 'password' });
    assert.equal(readFileSync(clipboard, 'utf8'), 'panoda-kalmasin');
    await flipAndRestart();
    assert.equal((await app.call('extensions_list')).running, true);
    assert.equal(readFileSync(clipboard, 'utf8'), '');
  });

  it('shows the permissions first and installs on confirmation', async () => {
    await openPanel();
    await app.click(button('Klasörden yükle'));
    await app.waitFor(MODAL);
    const review = await app.evaluate(`document.querySelector(${JSON.stringify(MODAL)}).textContent`);
    assert.match(review, /storage/);
    assert.match(review, /http:\/\/127\.0\.0\.1\/\*/);
    assert.match(review, /parolalar/);
    await shot('35-extension-review', app.pids()[0]);
    assert.equal((await app.call('extensions_list')).items.length, 0);
    await app.click(button('Eklentiyi yükle'));
    await app.waitFor(`[aria-label="Aç: ${NAME}"]`);
    await shot('36-extensions', app.pids()[0]);
    await closePanel();
  });

  it('runs its content script, worker and own storage on pages', async () => {
    const first = await loaded(await visit());
    assert.equal(first.kzWorker, 'pong');
    const again = await loaded(await visit());
    assert.equal(Number(again.kzRuns), Number(first.kzRuns) + 1);
  });

  it('never runs in the browser UI or in a private tab', async () => {
    assert.equal(await app.evaluate('document.documentElement.dataset.kzRuns ?? null'), null);
    await untouched(await visit('[aria-label="Yeni gizli sekme"]'));
  });

  it('opens its popup in a window that cannot reach the vault', async () => {
    await openPanel();
    await app.click(`[aria-label="Aç: ${NAME}"]`);
    const popup = await until(
      'popup answered',
      async () => (await views()).find((v) => v.label === 'ext-popup' && v.title.startsWith('runs=')),
      { timeout: 30000, interval: 500 },
    );
    assert.match(popup.url, /^chrome-extension:\/\/[a-p]{32}\/popup\.html$/);
    assert.match(popup.title, /^runs=[1-9]\d* ipc=(yok|reddedildi|yanitsiz)$/);
    console.log(`      (${popup.title})`);
    await closePanel();
  });

  it('keeps working after the session is cleared, which still empties the page profile', async () => {
    const page = await visit();
    await read(page, `(document.cookie = 'kalan=1; max-age=3600; path=/', true)`);
    await app.click('[aria-label="Oturumu temizle"]');
    await app.click(button('Temizle'));
    await until('every page closed', async () => !(await views()).some((v) => v.label.startsWith('pane-')), { timeout: 20000 });
    const again = await goToSecond();
    assert.equal(await read(again, `document.cookie`), '');
    assert.equal((await loaded(again)).kzWorker, 'pong');
  });

  it('stops as soon as it is disabled, and runs again when enabled', async () => {
    const enabled = async () => (await app.call('extensions_list')).items[0].enabled;
    await openPanel();
    await app.click(ITEM);
    await until('disabled', async () => (await enabled()) === false);
    await closePanel();
    await untouched(await visit());

    await openPanel();
    await app.click(ITEM);
    await until('enabled', enabled);
    await closePanel();
    assert.equal((await loaded(await visit())).kzWorker, 'pong');
  });

  it('does not run while support is switched off, even though it stays installed', async () => {
    await flipAndRestart();
    const list = await app.call('extensions_list');
    assert.equal(list.running, false);
    assert.equal(list.items.length, 1);
    await untouched(await visit());

    await flipAndRestart();
    assert.equal((await loaded(await visit())).kzWorker, 'pong');
  });

  it('is gone from pages once removed', async () => {
    await openPanel();
    await app.click(`[aria-label="Kaldır: ${NAME}"]`);
    await app.click(`[aria-label="Kaldırmayı onayla: ${NAME}"]`);
    await until('removed', async () => (await app.call('extensions_list')).items.length === 0);
    await closePanel();
    await untouched(await visit());
  });

  it('does not stay running behind an extension window when KUZGUN is closed', async () => {
    writeFileSync(join(PICK_DIR, 'pick.txt'), source);
    await openPanel();
    await app.click(button('Klasörden yükle'));
    await app.click(button('Eklentiyi yükle'));
    await app.click(`[aria-label="Aç: ${NAME}"]`);
    await until('popup open', async () => (await views()).some((v) => v.label === 'ext-popup'), { timeout: 30000 });
    await closePanel();
    await app.click('[aria-label="Pencereyi kapat"]');
    await until('process gone', () => app.pids().length === 0, { timeout: 20000, interval: 500 });
  });
});
