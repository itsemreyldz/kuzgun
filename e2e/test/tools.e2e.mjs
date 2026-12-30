// Page cleaners, power tools, game mode and the network switch, on the real app.
// Runs after app.e2e.mjs: the vault exists, is unlocked and has one blank tab.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { restart } from './hooks.mjs';
import { findSetting, invoke, paneKey, panes, paneRead, ROOT, session, shot, sleep, tabNames, text, tool, typeAddress, until, visiblePanes, closeSettings, typeInPalette, closeOwnPage } from './helpers.mjs';
import { createHash } from 'node:crypto';
import { RANGED_BODY, startSite } from './server.mjs';
import { startStandalone } from './standalone.mjs';

const $ = (sel) => session.browser.$(sel);
const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const toast = () => text('[aria-live="polite"]');
const DIALOG = '[role="dialog"][aria-modal="true"]';

let site;
/** The visible page once it shows `path` of the local site and has its title. */
const onPage = (path, title) =>
  until(
    `${path} loaded`,
    async () => (await visiblePanes()).find((v) => v.url.includes(path) && (!title || v.title === title)),
    { timeout: 30000, interval: 300 },
  );
const open = async (path, title) => {
  await typeAddress(`${site.url}${path.replace(/^\//, '')}`);
  return onPage(path, title);
};
const palette = async (command) => {
  await $('[aria-label="Komut paleti"]').click();
  await typeInPalette(command);
};

before(async () => {
  site = await startSite();
});
after(async () => {
  await site?.close();
});

describe('KUZGUN desktop — page cleaners', function () {
  it('dresses search results as KUZGUN Search and strips ads and tracking', async () => {
    const page = await open('/search?q=kuzgun&udm=14', 'kuzgun - Arama');
    await until('cockpit header', () => paneRead(page.label, `!!document.getElementById('kuzgun-search')`));
    const seen = await paneRead(
      page.label,
      `({
        ads: !!document.getElementById('tads'),
        one: document.getElementById('one').href,
        ping: document.getElementById('one').hasAttribute('ping'),
        two: document.getElementById('two').href,
        note: document.getElementById('kuzgun-search').shadowRoot.textContent,
        background: getComputedStyle(document.body).backgroundColor,
        dark: matchMedia('(prefers-color-scheme: dark)').matches,
      })`,
    );
    assert.equal(seen.ads, false);
    assert.equal(seen.one, 'https://example.com/kuzgun?id=7');
    assert.equal(seen.ping, false);
    assert.equal(seen.two, 'https://example.org/yazi?page=2');
    assert.match(seen.note, /Kaynak: Google.*sonuçları Google hazırlar/s);
    assert.equal(seen.background, seen.dark ? 'rgb(14, 15, 19)' : 'rgb(246, 247, 249)', 'the page follows what sites are told');
    await shot('20-search-fixture');
  });

  it('keeps the KUZGUN look and the ad cleaning on the other result tabs', async () => {
    const page = await open('/search?q=kuzgun&udm=2', 'kuzgun - Arama');
    await until('cockpit header', () => paneRead(page.label, `!!document.getElementById('kuzgun-search')`));
    const seen = await paneRead(
      page.label,
      `({
        ads: !!document.getElementById('tads'),
        current: document.getElementById('kuzgun-search').shadowRoot.querySelector('[aria-current]').textContent,
        tabs: document.getElementById('kuzgun-search').shadowRoot.querySelectorAll('nav a').length,
        restore: document.getElementById('kuzgun-search').shadowRoot.querySelectorAll('button').length,
      })`,
    );
    assert.deepEqual(seen, { ads: false, current: 'Görseller', tabs: 6, restore: 0 });
  });

  it('rejects a cookie banner without ever accepting', async () => {
    const page = await open('/cookies', 'Çerez Sayfası');
    await until('reject pressed', () => site.count('/rejected') > 0);
    assert.equal(site.count('/accepted'), 0);
    assert.equal(await paneRead(page.label, `getComputedStyle(document.getElementById('onetrust-banner-sdk')).display`), 'none');
  });

  it('hides the ad boxes, mutes a video ad and never plays it on or skips it (stand-in player)', async () => {
    // A tab of its own: the engine remembers a press through every page of the same site in one tab.
    await session.browser.$('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    // The test build treats "localhost" as YouTube.
    await typeAddress(`${site.url.replace('127.0.0.1', 'localhost')}watch`);
    const page = await onPage('/watch', 'Video Sayfası');
    const look = () => paneRead(page.label, `({ muted: document.querySelector('video').muted, at: document.querySelector('video').currentTime, box: getComputedStyle(document.querySelector('#player-ads')).display })`);
    await until('the ad box hidden', async () => (await look()).box === 'none', { timeout: 10000 });
    await sleep(1200);
    // Nobody has used the page yet: its player is left entirely to it.
    assert.deepEqual(await look(), { muted: false, at: 0, box: 'none' });
    await paneKey(page.label, 'a', 65);
    await until('the press counted', () => paneRead(page.label, 'navigator.userActivation.hasBeenActive'));
    await paneRead(page.label, `(document.querySelector('video').dispatchEvent(new Event('playing')), true)`);
    assert.deepEqual(await look(), { muted: true, at: 0, box: 'none' }, 'muted, not wound on');
    assert.equal(site.count('/skipped'), 0, 'the skip button is the person’s');
  });

  /** Google's own refusal pages: consent and "unusual traffic". Anything else must be the results. */
  const refused = (url) => url.hostname.startsWith('consent.') || url.pathname.startsWith('/sorry');
  /** What was sent to Google: on a refusal page, the address it says it will continue to. */
  const asked = (url) => (refused(url) ? new URL(url.searchParams.get('continue')) : url);

  it('searching from the address bar lands on Google web results', async () => {
    await typeAddress('kuzgun kuşu');
    const page = await until('Google answered', async () => (await visiblePanes()).find((v) => v.url.includes('google.') && v.title), {
      timeout: 60000,
      interval: 500,
    });
    // Long enough for Google's script check to redirect (a frozen prototype once sent it to a 404).
    await sleep(4000);
    const url = asked(new URL((await visiblePanes()).find((v) => v.label === page.label).url));
    assert.equal(url.pathname, '/search');
    assert.equal(url.searchParams.get('udm'), '14');
  });

  it('searching from the new-tab page opens the same web results', async () => {
    await session.browser.$('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    const box = await session.browser.$('[data-testid="start-page"] #home-search');
    await box.waitForClickable({ timeout: 5000 });
    await box.click();
    await shot('20a-new-tab-search');
    await session.browser.keys([...'siyah kuzgun', 'Enter']);
    const page = await until('Google answered', async () => (await visiblePanes()).find((v) => v.url.includes('google.') && v.title), {
      timeout: 60000,
      interval: 500,
    });
    const url = asked(new URL(page.url));
    assert.equal(url.pathname, '/search');
    assert.equal(url.searchParams.get('q'), 'siyah kuzgun');
    assert.equal(url.searchParams.get('udm'), '14');
  });

  it('dresses the real Google result page (second app instance, without WebDriver)', async function () {
    // A fixed port: with one the engine chose, pages see navigator.webdriver and Google holds back.
    const app = await startStandalone(PASSWORD, { port: 9333 });
    try {
      const page = await app.open('https://www.google.com/search?udm=14&q=kuzgun', 'google.');
      const seen = await until(
        'results or a refusal',
        async () => {
          const url = new URL(await page.url());
          if (refused(url)) return { refused: url.pathname };
          const found = await page.evaluate(`({
            titles: document.querySelectorAll('#rso a h3').length,
            header: !!document.getElementById('kuzgun-search'),
            ads: document.querySelectorAll('#tads, #tadsb, [data-text-ad]').length,
          })`).catch(() => null);
          return found?.titles > 0 && found;
        },
        { timeout: 45000, interval: 1000 },
      );
      if (seen.refused) {
        console.log(`      (Google showed ${seen.refused}; cockpit not checked)`);
        return this.skip();
      }
      assert.equal(seen.header, true, 'cockpit header on the real result page');
      assert.equal(seen.ads, 0);
      console.log(`      (real Google: ${seen.titles} result titles on the dressed page)`);
      const png = await page.screenshot();
      if (png) writeFileSync(join(ROOT, 'shots', '21-search-google.png'), Buffer.from(png, 'base64'));
    } finally {
      app.stop();
    }
  });
});

describe('KUZGUN desktop — power tools', function () {
  /** Colour of the page as painted, at a CSS pixel of the page. */
  async function pixel(label, x, y) {
    const picture = await invoke('ocr_capture', { id: label.replace(/^pane-/, '') });
    const rgb = await session.browser.executeAsync(
      (src, x, y, done) => {
        const img = new Image();
        img.onload = () => {
          const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
          const g = canvas.getContext('2d');
          g.drawImage(img, 0, 0);
          done([...g.getImageData(x * devicePixelRatio, y * devicePixelRatio, 1, 1).data.slice(0, 3)]);
        };
        img.src = src;
      },
      picture,
      x,
      y,
    );
    await invoke('ocr_discard');
    return rgb;
  }
  // The shell's own canvas noise may move a channel by one or two.
  const near = (rgb, want) => rgb.every((v, i) => Math.abs(v - want[i]) <= 3);
  const painted = (label, x, y, want, what) =>
    until(what, async () => near(await pixel(label, x, y), want), { timeout: 8000, interval: 300 });

  it('Alt+D darkens a light page without touching its colours, also on the next page', async () => {
    const page = await open('/light', 'Açık Renkli Sayfa');
    const box = await paneRead(page.label, `(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector('img').getBoundingClientRect())`);
    const empty = { x: 500, y: 400 };
    const RED = [225, 29, 72];
    await painted(page.label, empty.x, empty.y, [255, 255, 255], 'white to begin with');
    await painted(page.label, box.x, box.y, RED, 'red picture');

    await paneKey(page.label, 'd', 68, { alt: true });
    await painted(page.label, empty.x, empty.y, [9, 9, 11], 'anthracite background');
    await painted(page.label, box.x, box.y, RED, 'the picture keeps its red');
    await shot('22-force-dark');

    // A new document in the same tab starts dark.
    await typeAddress(`${site.url}light?again=1`);
    await onPage('again=1', 'Açık Renkli Sayfa');
    await painted(page.label, empty.x, empty.y, [9, 9, 11], 'still dark after navigating');
    await paneKey(page.label, 'd', 68, { alt: true });
    await painted(page.label, empty.x, empty.y, [255, 255, 255], 'white again');
  });

  it('Alt+Q shows a QR code for the page over the hidden webview', async () => {
    const page = await open('/second', 'İkinci Sayfa');
    await paneKey(page.label, 'q', 81, { alt: true });
    await $(`${DIALOG} svg[role="img"]`).waitForDisplayed({ timeout: 8000 });
    assert.equal((await visiblePanes()).length, 0);
    assert.match(await text(DIALOG), /Sayfa adresi/);
    assert.match(await text(DIALOG), /\/second/);
    await shot('23-qr');
    await session.browser.keys('Escape');
    await until('page visible again', async () => (await visiblePanes()).length === 1);
  });

  it('Alt+S reads the text on the page with Windows OCR', async function () {
    const page = await open('/ocr', 'Okuma Sayfası');
    await sleep(800);
    await paneKey(page.label, 's', 83, { alt: true });
    await $('[data-testid="ocr-surface"] img').waitForDisplayed({ timeout: 10000 });
    await shot('24-ocr-select');
    await $('button=Tüm sayfayı oku').click();
    const message = await until('recognition finished', async () => {
      const t = await toast();
      return /panoya kopyalandı|bulunamadı|yüklü değil/.test(t) ? t : null;
    });
    if (/yüklü değil/.test(message)) this.skip();
    assert.match(message, /panoya kopyalandı/);
    assert.match(await invoke('e2e_clipboard'), /KUZGUN\s+READS\s+2026/i);
  });

  it('the menu entry can read too (the page is shown again before the picture is taken)', async () => {
    await open('/ocr', 'Okuma Sayfası');
    await tool('Alandan metin oku');
    await $('[data-testid="ocr-surface"] img').waitForDisplayed({ timeout: 10000 });
    await $('button=Vazgeç').click();
    await until('page visible again', async () => (await visiblePanes()).length === 1);
  });

  /** What a page and the server see of the machine. */
  const fingerprint = async (label) =>
    paneRead(label, `({ cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory, agent: navigator.userAgent })`);
  const consistent = async (label, path) => {
    const profile = await invoke('identity_get');
    const seen = await fingerprint(label);
    assert.equal(seen.cores, profile.cores);
    assert.equal(seen.memory, profile.memory_gb);
    assert.ok(seen.agent.includes('Edg/'), seen.agent);
    const sent = site.hits.filter((h) => h.path === path).at(-1).agent;
    assert.equal(sent, seen.agent, 'the header and navigator.userAgent agree');
    return profile;
  };

  it('tells a site what the engine says of itself, and leaves the functions of the browser as they are', async () => {
    const page = await open('/second', 'İkinci Sayfa');
    const names = `navigator.userAgentData.getHighEntropyValues(['fullVersionList']).then((v) => v.fullVersionList)`;
    const own = await session.browser.execute(() => navigator.userAgentData.getHighEntropyValues(['fullVersionList']).then((v) => v.fullVersionList));
    assert.ok(own.some((b) => b.brand === 'Chromium'));
    // The page keeps its answer for the next question: reading does not wait for a promise.
    await paneRead(page.label, `(${names}.then((v) => (document.documentElement.dataset.names = JSON.stringify(v))), 0)`);
    const told = await until('names', () => paneRead(page.label, `document.documentElement.dataset.names`));
    assert.deepEqual(JSON.parse(told), own);
    const notes = await paneRead(page.label, `({ code: Function.prototype.toString.call(Notification), given: Notification.permission })`);
    assert.match(notes.code, /\[native code\]/);
    assert.notEqual(notes.given, 'granted', 'nobody was asked');
  });

  it('presents one coherent hardware profile and rotates it on request', async () => {
    const page = await open('/second', 'İkinci Sayfa');
    const before = await consistent(page.label, '/second');

    const loads = site.count('/second');
    await palette('Yeni Donanım Profili');
    await $('[data-testid="current-profile"]').waitForDisplayed({ timeout: 5000 });
    assert.match(await text('[data-testid="current-profile"]'), new RegExp(before.id));
    await shot('25-rotate');
    await $('button=Yeni profil üret').click();
    await until('profile changed', async () => (await invoke('identity_get')).id !== before.id);
    await until('page reopened', () => site.count('/second') > loads, { timeout: 30000 });
    const again = await onPage('/second', 'İkinci Sayfa');
    const after = await consistent(again.label, '/second');
    assert.notEqual(after.id, before.id);
  });

  it('generates an address and says it cannot receive mail', async () => {
    await palette('Geçici E-Posta');
    await $(`${DIALOG} output`).waitForDisplayed({ timeout: 5000 });
    const address = await text(`${DIALOG} output`);
    assert.match(address, /^kz-[a-z2-9]{10}@kuzgun.invalid$/);
    assert.match(await text(DIALOG), /gelen kutusu yoktur/);
    await $('button=Panoya kopyala').click();
    await until('copied', async () => (await invoke('e2e_clipboard')) === address);
    await shot('26-email');
    await session.browser.keys('Escape');
  });
});

describe('KUZGUN desktop — download centre', function () {
  const named = async (start) => (await invoke('downloads_list')).filter((d) => d.file_name.startsWith(start));

  /** Ask the page for `path` and wait for the download it starts to leave "active". */
  async function fetchFile(path, start) {
    const had = new Set((await named(start)).map((d) => d.id));
    await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    const page = await open('/second', 'İkinci Sayfa');
    await paneRead(page.label, `(location.href = '${path}', true)`);
    return until('the download stops moving', async () => (await named(start)).find((d) => !had.has(d.id) && d.state !== 'active'), { timeout: 90000, interval: 200 });
  }

  it('goes on from where a broken connection stopped, and the file is whole', async () => {
    let item = await fetchFile('/ranged?cut', 'parcali');
    if (item.state === 'interrupted') {
      await invoke('download_resume', { id: item.id });
      item = await until('finished after resuming', async () => (await named('parcali')).find((d) => d.id === item.id && d.state === 'ready'), { timeout: 90000, interval: 300 });
    }
    assert.deepEqual((await named('parcali')).map((d) => d.state), ['ready'], 'the engine picking it up again is not a second download');
    assert.equal(item.state, 'ready');
    assert.ok(site.hits.some((h) => h.path === '/ranged' && h.range), 'it asked only for what was missing');
    assert.equal(await invoke('download_hash', { id: item.id }), createHash('sha256').update(RANGED_BODY).digest('hex'));
    await invoke('download_remove', { id: item.id });
  });

  it('fetches a pasted link over several connections and the file is whole', async () => {
    const before = site.hits.filter((h) => h.path === '/ranged').length;
    const id = await invoke('download_url', { url: `${site.url}ranged` });
    const item = await until('our own download is ready', async () => (await named('parcali')).find((d) => d.id === id && d.state === 'ready'), { timeout: 60000, interval: 300 });
    assert.equal(item.parts, 4);
    const asked = site.hits.filter((h) => h.path === '/ranged').slice(before);
    assert.ok(asked.filter((h) => h.range.startsWith('bytes=')).length >= 5, 'the probe and the pieces');
    assert.ok(asked.every((h) => !h.cookie), 'no cookies are sent');
    assert.equal(await invoke('download_hash', { id }), createHash('sha256').update(RANGED_BODY).digest('hex'));
    await invoke('download_remove', { id });
  });

  it('takes over a running page download and fetches it in pieces', async () => {
    await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    const page = await open('/second', 'İkinci Sayfa');
    await paneRead(page.label, `(location.href = '/ranged', true)`);
    const running = await until('the page download runs', async () => (await named('parcali')).find((d) => d.state === 'active' && d.total > 0), { timeout: 30000, interval: 100 });
    const id = await invoke('download_split', { id: running.id });
    const item = await until('finished in pieces', async () => (await named('parcali')).find((d) => d.id === id && d.state === 'ready'), { timeout: 60000, interval: 300 });
    assert.deepEqual((await named('parcali')).map((d) => d.id), [item.id], 'the original is gone');
    assert.equal(await invoke('download_hash', { id }), createHash('sha256').update(RANGED_BODY).digest('hex'));
    await invoke('download_remove', { id });
  });

  it('holds the speed limit chosen in the download panel', async () => {
    const limit = async (value) => {
      await $('[aria-label^="İndirmeler"]').click();
      await $('[data-testid="downloads-page"] select').selectByAttribute('value', value);
      await closeOwnPage('downloads-page');
    };
    await limit('2048');
    const start = Date.now();
    const item = await fetchFile('/big', 'buyuk');
    const seconds = (Date.now() - start) / 1000;
    await limit('0');
    assert.equal(item.state, 'ready');
    assert.ok(seconds > 9, `24 MB at 2 MB/s took only ${seconds.toFixed(1)} s`);
    await invoke('download_remove', { id: item.id });
  });
});

describe('KUZGUN desktop — game mode', function () {
  const badge = () => session.browser.execute(() => document.querySelector('footer').textContent.includes('Gamer Pulse aktif'));
  const BIG_BYTES = 384 * 64 * 1024;

  /** Seconds from asking for the 24 MB file until it is fully in the cache. */
  async function download() {
    const mine = async () => (await invoke('downloads_list')).filter((d) => d.file_name.startsWith('buyuk'));
    const had = new Set((await mine()).map((d) => d.id));
    // A new tab each time: Chromium lets one tab start only one download on its own.
    await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    const page = await open('/second', 'İkinci Sayfa');
    const start = Date.now();
    await paneRead(page.label, `(location.href = '/big', true)`);
    const finished = await until(
      'download finished',
      async () => {
        const mineNow = (await mine()).find((d) => !had.has(d.id));
        if (mineNow?.state === 'failed') throw new Error(`download failed at ${mineNow.received} bytes`);
        return mineNow?.state === 'ready' && mineNow;
      },
      { timeout: 90000, interval: 200 },
    );
    assert.equal(finished.received, BIG_BYTES);
    return (Date.now() - start) / 1000;
  }

  it('the More menu switch sleeps background tabs and shows the badge', async () => {
    await open('/second', 'İkinci Sayfa');
    await $('[aria-label="Yeni sekme"]:not([role="tab"])').click();
    await open('/light', 'Açık Renkli Sayfa');
    await until('two pages alive', async () => (await panes()).length >= 2);
    assert.equal(await badge(), false);
    await tool('Oyun Modu');
    await until('badge', badge);
    // Notices appear in the middle of the status bar: the badge must stay clear of them.
    const place = await session.browser.execute(() => {
      const el = [...document.querySelectorAll('footer [role="status"]')].find((e) => e.textContent === 'Gamer Pulse aktif');
      const r = el.getBoundingClientRect();
      return { left: r.left, onTop: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el };
    });
    assert.ok(place.left < 40, `badge starts at ${place.left}px`);
    assert.equal(place.onTop, true);
    await until('only the page on screen is left', async () => (await panes()).length === 1);
    assert.ok((await tabNames()).some((n) => /uyuyor/.test(n)));
    await shot('27-game-mode');
  });

  it('slows downloads while on, without breaking them', async () => {
    const slow = await download();
    await tool('Oyun Modu');
    await until('badge gone', async () => !(await badge()));
    const fast = await download();
    console.log(`      (24 MB: ${slow.toFixed(1)} s in game mode, ${fast.toFixed(1)} s without)`);
    // 2 MB/s allows 12 s; the first half second runs before the first progress report.
    assert.ok(slow > 7, `expected throttling, took ${slow.toFixed(1)} s`);
    assert.ok(fast < slow / 2, `expected full speed again, took ${fast.toFixed(1)} s`);
  });

  it('notices a real full-screen window by itself and lets go when it closes', async function () {
    const game = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'fake-game.ps1')], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let output = '';
    game.stdout.on('data', (d) => (output += d));
    try {
      await until('stand-in game on screen', () => /FOREGROUND=(True|False)/.test(output), { timeout: 20000 });
      // Windows may refuse to give a background process the foreground; then there is nothing to detect.
      if (/FOREGROUND=False/.test(output)) {
        console.log('      (Windows did not give the stand-in window the foreground; detection not checked)');
        this.skip();
      }
      await until('detected', async () => (await invoke('game_status')).detected, { timeout: 8000 });
      await until('badge', badge);
    } finally {
      game.stdin.end('quit\n');
      await new Promise((r) => (game.exitCode === null ? game.once('exit', r) : r()));
    }
    await until('released', async () => !(await invoke('game_status')).detected, { timeout: 8000 });
    await until('badge gone', async () => !(await badge()));
  });
});

describe('KUZGUN desktop — network optimisation (opt-in)', function () {
  const flip = async () => {
    await tool('Ayarlar');
    const toggle = await findSetting('//div[starts-with(normalize-space(), "Bağlantı kararlılığı")]/../../button[@role="switch"]');
    await toggle.waitForClickable({ timeout: 5000 });
    await toggle.click();
    await $('button=Şimdi yeniden başlat').waitForDisplayed({ timeout: 5000 });
    await shot('28-dpi-setting');
    await closeSettings();
  };

  it('is off until switched on, and then routes pages through the local proxy after a restart', async () => {
    assert.equal(await invoke('dpi_running'), false);
    await flip();
    await restart(PASSWORD);
    assert.equal(await invoke('dpi_running'), true);

    // Plain HTTP through the proxy arrives one request per connection.
    const loads = site.count('/second');
    await open('/second', 'İkinci Sayfa');
    assert.ok(site.count('/second') > loads);
    assert.equal(site.hits.filter((h) => h.path === '/second').at(-1).connection, 'close');

    // HTTPS: name resolved over DoH, ClientHello fragmented, TLS end to end.
    await typeAddress('https://example.com/');
    await until('example.com loaded', async () => (await visiblePanes()).some((v) => v.title === 'Example Domain'), {
      timeout: 45000,
      interval: 500,
    });
    await shot('29-dpi-https');
  });

  it('switching it off restores the direct connection', async () => {
    await flip();
    await restart(PASSWORD);
    assert.equal(await invoke('dpi_running'), false);
    await open('/second', 'İkinci Sayfa');
    assert.notEqual(site.hits.filter((h) => h.path === '/second').at(-1).connection, 'close');
  });
});
