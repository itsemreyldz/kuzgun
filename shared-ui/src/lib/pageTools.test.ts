// The in-page tools and the fingerprint guard, each evaluated in its own window
// exactly as they ship. Behaviour that needs real input (gestures, link letters,
// video) is covered by the end-to-end suite; synthetic events must do nothing.

import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import toolsSource from '../../../core-vault/src/page_scripts/tools.js?raw';
import guardSource from '../../../core-vault/src/fingerprint_guard.js?raw';

interface Tools {
  applyPrefs(p: object): void;
  hideLast(): string;
  reader(): { title: string; blocks: { tag: string; text: string }[] };
  toc(on: boolean): number;
  fingerprints(): number[];
  highlightNew(seen: number[]): number;
  restoreForm(fields: [string, string][]): number;
  fillIdentity(who: Record<string, string>): number;
  facts(): { title: string; price: string; specs: [string, string][] };
}

const ON = { sites: {}, accent: '#10B981', preview: 'alt', gestures: true, hints: true, forms: true, video: true, clipboard: true, dictionary: true, warm: 0 };

function page(body: string, cfg: object = ON, url = 'https://www.example.com/a') {
  const dom = new JSDOM(`<!doctype html><title>Sayfa</title><body>${body}</body>`, { url, runScripts: 'outside-only' });
  const send = vi.fn<(name: string, query: string) => void>();
  const install = dom.window.eval(`(${toolsSource.slice(toolsSource.indexOf('(send, cfg)')).trim()})`) as (s: unknown, c: unknown) => void;
  install(send, cfg);
  const kz = (dom.window as unknown as { __kz: Tools }).__kz;
  return { dom, doc: dom.window.document, kz, send };
}

const css = (doc: Document) => [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n');

describe('page tools', () => {
  it('keeps the chosen elements of a site hidden and cannot be replaced by the page', () => {
    const { dom, doc } = page('<div id="promo">x</div>', { ...ON, sites: { 'example.com': { hidden: ['#promo', 'a{}body'], font_scale: 120 } } });
    expect(css(doc)).toContain('#promo { display: none !important; }');
    expect(css(doc)).not.toContain('a{}body');
    expect(css(doc)).toContain('zoom: 1.2');
    expect(dom.window.eval('try { window.__kz = null; } catch (e) {} typeof window.__kz.reader')).toBe('function');
  });

  it('hides the whole floating box that was right-clicked', () => {
    const { dom, doc, kz } = page('<div id="wall" style="position:fixed"><p><button>Kapat</button></p></div><p>metin</p>');
    doc.querySelector('button')!.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true }));
    expect(kz.hideLast()).toBe('#wall');
    expect(css(doc)).toContain('#wall { display: none !important; }');
  });

  it('reads the article without menus and lists its headings on the left edge', () => {
    const { doc, kz } = page(`<nav><p>Menü menü menü</p></nav><article><h1>Başlık</h1><p>${'Uzun bir paragraf. '.repeat(5)}</p><h2>Alt</h2></article>`);
    expect(kz.reader().blocks.map((b) => b.tag)).toEqual(['h1', 'p', 'h2']);
    expect(kz.toc(true)).toBe(2);
    expect([...doc.querySelectorAll('[data-kz-toc] button')].map((b) => b.textContent)).toEqual(['Başlık', 'Alt']);
    kz.toc(false);
    expect(doc.querySelector('[data-kz-toc]')).toBeNull();
  });

  it('marks only paragraphs that were not there last time', () => {
    const first = page('<article><p>eski paragraf</p></article>');
    const seen = first.kz.fingerprints();
    const second = page('<article><p>eski paragraf</p><p>yeni paragraf</p></article>');
    expect(second.kz.highlightNew(seen)).toBe(1);
    expect(second.doc.querySelector('[data-kz-new]')?.textContent).toBe('yeni paragraf');
  });

  it('never puts text back into secret fields', () => {
    const { doc, kz } = page('<input id="n"><input id="p" type="password"><input id="c" name="card-number"><textarea id="t">dolu</textarea>');
    expect(kz.restoreForm([['#n', 'Ada'], ['#p', 'x'], ['#c', '4111'], ['#t', 'ezme']])).toBe(1);
    expect(doc.querySelector<HTMLInputElement>('#n')!.value).toBe('Ada');
    expect(doc.querySelector<HTMLInputElement>('#p')!.value).toBe('');
    expect(doc.querySelector<HTMLTextAreaElement>('#t')!.value).toBe('dolu');
  });

  it('gives the page no way to announce a copied address itself', () => {
    const { dom, doc, send } = page('<input value="0x52908400098527886E0F7030069857D2E4169EE7">');
    expect(dom.window.eval('typeof window.__kz.noteCopy')).toBe('undefined');
    const input = doc.querySelector('input')!;
    input.select();
    input.dispatchEvent(new dom.window.Event('copy', { bubbles: true }));
    expect(send).not.toHaveBeenCalled();
  });

  it('ignores events the page made up itself', () => {
    const { dom, doc, send } = page('<a href="https://x.example/">bağlantı</a><input>');
    const win = dom.window;
    const link = doc.querySelector('a')!;
    link.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true, altKey: true }));
    link.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, button: 2, clientX: 300 }));
    link.dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true, button: 2, clientX: 10 }));
    doc.body.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true, key: 'f' }));
    doc.querySelector('input')!.dispatchEvent(new win.Event('input', { bubbles: true }));
    expect(doc.querySelector('[data-kz-hint]')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('collects what a product page says about itself', () => {
    const { kz } = page(
      '<script type="application/ld+json">{"@type":"Product","name":"Kulaklık","offers":{"price":"999","priceCurrency":"TRY"}}</script><table><tr><th>Renk</th><td>Siyah</td></tr></table>',
    );
    expect(kz.facts()).toMatchObject({ title: 'Kulaklık', price: '999 TRY', specs: [['Renk', 'Siyah']] });
  });
});

describe('fingerprint guard', () => {
  it('blurs font probing and typing rhythm', () => {
    const dom = new JSDOM('<!doctype html><body>', { url: 'https://a.example/', runScripts: 'outside-only' });
    dom.window.eval(`window.CanvasRenderingContext2D = class { constructor() { this.font = '12px Arial'; } measureText(t) { return { width: t.length * 5 }; } getImageData() {} };`);
    dom.window.eval(guardSource);
    const width = dom.window.eval('new CanvasRenderingContext2D().measureText("abcd").width') as number;
    expect(width).not.toBe(20);
    expect(Math.abs(width - 20)).toBeLessThan(0.02);
    expect(dom.window.eval('new CanvasRenderingContext2D().measureText("abcd").width')).toBe(width);
    expect((dom.window.eval('new KeyboardEvent("keydown").timeStamp') as number) % 100).toBe(0);
  });
});
