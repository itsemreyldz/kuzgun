// Does every text fit? Walks the interface in the two longest languages, in the smallest
// window, and reports text that is cut off, spills out or runs into its neighbour.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cdp, closeSettings, ROOT, session, shot, sleep, typeAddress, until, visiblePanes, typeInPalette } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (s) => session.browser.$(s);

/** Turkish source text → the text of `lang`, from the dictionary files themselves. */
async function dictionary(lang) {
  const dir = join(ROOT, '..', 'shared-ui', 'src', 'locales', lang);
  const parts = await Promise.all(
    readdirSync(dir)
      .filter((f) => f.startsWith('part'))
      .map((f) => import(pathToFileURL(join(dir, f)).href)),
  );
  return Object.assign({}, ...parts.map((p) => p.default));
}

const SURFACES = [
  'Yer imlerini aç',
  'Geçmişi aç',
  'İndirmeleri aç',
  'Parolalar',
  'Notlar, kartlar, belgeler',
  'Sayfa araçları (okuma, yazı, video, gizlenen öğeler)',
  'Yerel yardımcı (özet, çeviri, soru, altyazı, sesli komut)',
  'Medya (çalanlar, kaydet, sesli dinle)',
  'Dosya istasyonu (PDF, görsel, ses dönüştürme)',
  'Sepet (topla ve sürükle)',
  'Çevrimdışı çanta (sayfayı sakla, eski kopyaları oku)',
  'Takip ve makrolar (fiyat gözcüsü, çoklu sayfa)',
  'Cihaz Eşitleme',
  'Eklentiler',
  'Kalkan denetimi',
  'Telefona dosya veya metin gönder',
  'Karşılaştırma tahtası',
  'Yeni Donanım Profili Üret',
  '@kuzgun.invalid Geçici E-Posta Üret',
  'Başka tarayıcıdan geçiş (yer imi, sekme, parola)',
  'Tema Stüdyosu',
];

/** Runs in the window. */
function misfits() {
  const out = [];
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
  const scrolls = (el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowX);
  const inScroller = (el) => {
    for (let node = el; node; node = node.parentElement) if (scrolls(node)) return true;
    return false;
  };
  const say = (what, el, text) => out.push(`${what}: <${el.tagName.toLowerCase()}> ${text.trim().slice(0, 90)}`);

  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') || !shown(el)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own && !el.matches('button, select')) continue;
    const style = getComputedStyle(el);
    const text = el.textContent ?? '';
    const cut = style.textOverflow === 'ellipsis';
    if (el.clientWidth > 1 && el.scrollWidth - el.clientWidth > 1 && !cut && !scrolls(el) && el.tagName !== 'SELECT') say('spills', el, text);
    const box = el.getBoundingClientRect();
    if ((box.right > window.innerWidth + 1 || box.left < -1) && !inScroller(el)) say('off the window', el, text);
    // A button or a heading that holds more than its dialog or panel is wide.
    const frame = el.closest('[role="dialog"], [role="menu"]');
    if (frame && frame !== el && !inScroller(el) && box.right > frame.getBoundingClientRect().right + 1) say('out of its panel', el, text);
  }

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let before = null;
  const rect = (node, from) => {
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, from + 1);
    return range.getBoundingClientRect();
  };
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent || !parent || parent.closest('svg, style, script, select') || !shown(parent)) continue;
    if (before && /[\p{L}.,:;!?”»)]$/u.test(before.textContent) && /^[\p{L}“«(]/u.test(node.textContent)) {
      const sentences = before.textContent.trim().includes(' ') && node.textContent.trim().includes(' ');
      if (before.parentElement !== parent || sentences) {
        const a = rect(before, before.textContent.length - 1);
        const b = rect(node, 0);
        if (a.width && b.width && Math.abs(a.top - b.top) < 4 && b.left - a.right > -1 && b.left - a.right < 1.5)
          say('runs together', parent, `${before.textContent.slice(-30)}|${node.textContent.slice(0, 30)}`);
      }
    }
    before = node;
  }
  return out;
}

async function palette(name) {
  await session.browser.keys(['Control', 'k']);
  await typeInPalette(name);
}

async function language(code) {
  const select = await $('[data-testid="language"]');
  await select.waitForDisplayed({ timeout: 10000 });
  await select.selectByAttribute('value', code);
  await until(`language ${code}`, () => session.browser.execute((c) => document.documentElement.lang === c, code));
}

describe('KUZGUN desktop — every text fits', function () {
  this.timeout(240000);
  let size;
  let site;
  before(async () => {
    site = await startSite();
    // Several panels are offered only while a web page is in front.
    await session.browser.keys(['Control', 't']);
    await typeAddress(`${site.url}uzun-yazi`);
    await until('the page', async () => (await visiblePanes()).some((v) => v.title === 'Kargaların Hafızası'), { timeout: 30000 });
    size = await session.browser.getWindowSize();
    // Only the viewport changes, which is what layout is measured against.
    await session.browser.setWindowSize(900, 600);
  });
  after(async () => {
    try {
      if (size) await session.browser.setWindowSize(size.width, size.height);
      // The driver only pretends the size: end that, or the interface stays drawn off its place.
      await cdp('Emulation.clearDeviceMetricsOverride');
    } finally {
      await site?.close();
    }
  });

  it('can tell a misfit when it sees one', async () => {
    assert.ok((await session.browser.execute(() => window.innerWidth)) <= 900, 'the small window is in effect');
    await session.browser.execute(() => {
      const box = document.createElement('div');
      box.id = 'misfit-probe';
      box.style.cssText = 'position:fixed;left:20px;top:200px;z-index:99;background:#000;color:#fff';
      box.innerHTML =
        '<div style="width:40px;white-space:nowrap">taşanuzunbirsözcük</div><p><span>bitişik</span><span>kelime</span></p>' +
        '<p style="position:fixed;left:870px;white-space:nowrap">pencerenin dışına</p>';
      document.body.append(box);
    });
    const found = (await session.browser.execute(misfits)).join('\n');
    await session.browser.execute(() => document.getElementById('misfit-probe').remove());
    assert.match(found, /spills: .*taşanuzun/);
    assert.match(found, /runs together: .*bitişik\|kelime/);
    assert.match(found, /off the window: .*pencerenin/);
  });

  for (const lang of ['de', 'ru']) {
    it(`in ${lang}, in the smallest window`, async () => {
      const words = await dictionary(lang);
      const name = (key) => key.startsWith('@') ? words[key] ?? key : words[key];
      const found = new Map();
      const look = async (where) => {
        await sleep(350);
        for (const problem of await session.browser.execute(misfits)) if (!found.has(problem)) found.set(problem, where);
      };

      await palette('Ayarlar');
      await language(lang);
      const sections = await session.browser.$$('//section[@data-testid="settings"]//nav//button');
      assert.ok((await sections.length) >= 11, 'every section is looked at');
      for (const section of sections) {
        await section.click();
        await look(`settings: ${await section.getText()}`);
      }
      await sections[0].click();
      await shot(`text-${lang}-settings`);
      await closeSettings();

      await session.browser.keys(['Control', 't']);
      await look('new tab');
      await shot(`text-${lang}-new-tab`);
      await session.browser.keys(['Control', 'w']);

      for (const surface of SURFACES) {
        assert.ok(name(surface), `no ${lang} text for ${surface}`);
        await palette(name(surface));
        await look(surface);
        await session.browser.keys('Escape');
        // History and Downloads are tabs of their own now: they close like a tab does.
        if (await session.browser.execute(() => !!document.querySelector('[data-testid="history-page"], [data-testid="downloads-page"]'))) await session.browser.keys(['Control', 'w']);
        await until(`${surface} closed`, () => session.browser.execute(() => !document.querySelector('[role="dialog"]')), { timeout: 5000 });
      }

      await palette(name('Ayarlar'));
      await language('tr');
      await closeSettings();
      assert.deepEqual([...found].map(([problem, where]) => `[${where}] ${problem}`), []);
    });
  }
});
