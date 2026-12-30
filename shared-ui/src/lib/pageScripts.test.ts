// The DOM scripts the shell injects into web pages (core-vault/src/page_scripts).
// Each file is one function expression, evaluated here exactly as it ships.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cookieSource from '../../../core-vault/src/page_scripts/cookie_cleaner.js?raw';
import darkSource from '../../../core-vault/src/page_scripts/force_dark.js?raw';
import searchSource from '../../../core-vault/src/page_scripts/search_cockpit.js?raw';
import youtubeSource from '../../../core-vault/src/page_scripts/youtube_cleaner.js?raw';

type Script = (cfg: Record<string, unknown>) => unknown;
const load = (source: string) => (0, eval)(source) as Script;

/** Every stylesheet the scripts added, constructed or as an element. */
const injectedCss = () =>
  [...(document.adoptedStyleSheets ?? [])].flatMap((sheet) => [...sheet.cssRules].map((r) => r.cssText)).join('') +
  document.head.textContent;

beforeEach(() => {
  vi.useFakeTimers();
  document.adoptedStyleSheets = [];
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.body.removeAttribute('style');
  window.history.replaceState({}, '', '/');
});
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(20_000); // let the observers disconnect
  vi.useRealTimers();
});

/** Click counter for the element with `id`. */
function clicks(id: string): () => number {
  let n = 0;
  document.getElementById(id)!.addEventListener('click', (e) => {
    e.preventDefault();
    n += 1;
  });
  return () => n;
}

describe('cookie banners', () => {
  it('presses reject, never accept', () => {
    document.body.innerHTML = `
      <div id="onetrust-banner-sdk">We use cookies
        <button id="onetrust-accept-btn-handler">Accept all</button>
        <button id="onetrust-reject-all-handler">Reject all</button>
      </div>`;
    const accepted = clicks('onetrust-accept-btn-handler');
    const rejected = clicks('onetrust-reject-all-handler');
    load(cookieSource)({ skip: [] });
    expect(rejected()).toBe(1);
    expect(accepted()).toBe(0);
    expect(injectedCss()).toContain('#onetrust-banner-sdk');
  });

  it('finds Turkish captions only inside a box about cookies, also when it appears late', async () => {
    document.body.innerHTML = '<div id="vote"><button id="other">Reddet</button></div>';
    const other = clicks('other');
    load(cookieSource)({ skip: [] });
    const box = document.createElement('div');
    box.className = 'cookie-notice';
    box.innerHTML = 'Çerez kullanıyoruz <button id="yes">Kabul et</button><button id="no">Tümünü Reddet</button>';
    document.body.appendChild(box);
    const yes = clicks('yes');
    const no = clicks('no');
    await vi.advanceTimersByTimeAsync(300);
    expect([other(), yes(), no()]).toEqual([0, 0, 1]);
  });

  it('leaves excepted sites alone', () => {
    document.body.innerHTML = '<button id="onetrust-reject-all-handler">Reject all</button>';
    const rejected = clicks('onetrust-reject-all-handler');
    load(cookieSource)({ skip: [location.hostname] });
    expect(rejected()).toBe(0);
  });
});

describe('YouTube ads', () => {
  // A page has the script once; here each test loads it again into the same document.
  const heard: Array<Parameters<typeof document.addEventListener>> = [];
  beforeEach(() => {
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((...args: Parameters<typeof document.addEventListener>) => {
      heard.push(args);
      add(...args);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const args of heard.splice(0)) document.removeEventListener(...args);
  });

  function player() {
    document.body.innerHTML = '<div class="html5-video-player"><video></video><button class="ytp-skip-ad-button" id="skip">Atla</button></div>';
    const video = document.querySelector('video')!;
    let time = 0;
    Object.defineProperty(video, 'duration', { configurable: true, get: () => 30 });
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => time, set: (v: number) => (time = v) });
    return { video, box: video.parentElement!, skipped: clicks('skip') };
  }

  it('does nothing to a normal video, mutes and skips an ad, then restores the sound', () => {
    load(youtubeSource)({ youtube_hosts: [location.hostname] });
    const { video, box, skipped } = player();
    video.dispatchEvent(new Event('playing'));
    expect([video.muted, video.currentTime, skipped()]).toEqual([false, 0, 0]);

    box.classList.add('ad-showing');
    video.dispatchEvent(new Event('playing'));
    expect([video.muted, video.currentTime, skipped()], 'just before the end: the ad ends by itself').toEqual([true, 29.9, 1]);

    box.classList.remove('ad-showing');
    video.dispatchEvent(new Event('timeupdate'));
    expect(video.muted).toBe(false);
  });

  it('leaves the film alone after the ad: a late event, a pause, a new film, and who had it muted keeps it muted', () => {
    load(youtubeSource)({ youtube_hosts: [location.hostname] });
    const { video, box, skipped } = player();
    video.muted = true;
    box.classList.add('ad-showing');
    video.dispatchEvent(new Event('loadedmetadata'));
    const during = skipped();
    expect(during).toBeGreaterThan(0);
    box.classList.remove('ad-showing');
    video.currentTime = 4;
    for (const late of ['durationchange', 'timeupdate', 'playing', 'waiting', 'error', 'pause']) video.dispatchEvent(new Event(late));
    expect([video.muted, video.currentTime, skipped()]).toEqual([true, 4, during]);
  });

  it('waits for the length of an ad that is not known yet, and touches no video outside the player', () => {
    load(youtubeSource)({ youtube_hosts: [location.hostname] });
    const { video, box } = player();
    Object.defineProperty(video, 'duration', { configurable: true, get: () => NaN });
    box.classList.add('ad-showing');
    video.dispatchEvent(new Event('loadedmetadata'));
    expect(video.currentTime).toBe(0);
    const other = document.body.appendChild(document.createElement('video'));
    other.dispatchEvent(new Event('playing'));
    expect(other.muted).toBe(false);
  });

  it('jumps once, however many events the jump makes, and covers what is left of the ad until YouTube takes it down', async () => {
    load(youtubeSource)({ youtube_hosts: [location.hostname] });
    const { video, box } = player();
    let at = 0;
    let jumps = 0;
    // As the engine does: every jump is followed by events of its own.
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: (v: number) => { at = v; if (++jumps < 50) video.dispatchEvent(new Event('timeupdate')); } });
    video.dispatchEvent(new Event('loadedmetadata'));
    const covered = () => box.hasAttribute('data-kz-skipped');
    expect([jumps, covered()]).toEqual([0, false]);

    box.classList.add('ad-showing');
    await Promise.resolve();
    expect([jumps, covered(), video.muted], 'without waiting for the next media event').toEqual([1, true, true]);
    for (let n = 0; n < 5; n++) video.dispatchEvent(new Event('timeupdate'));
    expect(jumps).toBe(1);

    box.classList.remove('ad-showing');
    await Promise.resolve();
    expect([covered(), video.muted], 'the film has its picture and its sound at once').toEqual([false, false]);
    // Other classes of the player come and go all the time.
    at = 4;
    box.classList.add('ytp-autohide');
    await Promise.resolve();
    expect([jumps, at]).toEqual([1, 4]);
  });

  it('shows an ad that plays on although it was sent to its end', () => {
    load(youtubeSource)({ youtube_hosts: [location.hostname] });
    const { video, box } = player();
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 3, set: () => {} });
    box.classList.add('ad-showing');
    video.dispatchEvent(new Event('playing'));
    expect(box.hasAttribute('data-kz-skipped')).toBe(false);
  });

  it('only runs on YouTube', () => {
    const add = vi.spyOn(document, 'addEventListener');
    load(youtubeSource)({ youtube_hosts: [] });
    expect(add).not.toHaveBeenCalled();
    add.mockRestore();
  });
});

describe('KUZGUN search', () => {
  const results = () => {
    document.body.innerHTML = `
      <div id="tads"><a href="/aclk?sa=l">Sponsorlu</a></div>
      <div id="rcnt"><div id="rso">
        <div><a id="one" href="/url?q=https://example.com/a%3Futm_source%3Dg%26id%3D7&sa=U" ping="/p" data-ved="x"><h3>Bir</h3></a></div>
        <div><a id="two" href="https://example.org/b?gclid=1&page=2"><h3>İki</h3></a></div>
        <div id="paid"><a href="https://www.googleadservices.com/pagead/aclk?x"><h3>Reklam</h3></a></div>
      </div></div>`;
  };
  const config = () => ({ search_hosts: [location.hostname], accent: '#38BDF8' });

  it('removes ads and tracking, and adds its header with the local-processing note', () => {
    window.history.replaceState({}, '', '/search?q=kuzgun&udm=14');
    results();
    load(searchSource)(config());
    expect(document.getElementById('tads')).toBeNull();
    expect(document.getElementById('paid')).toBeNull();
    const one = document.getElementById('one') as HTMLAnchorElement;
    expect(one.href).toBe('https://example.com/a?id=7');
    expect(one.hasAttribute('ping') || one.hasAttribute('data-ved')).toBe(false);
    expect((document.getElementById('two') as HTMLAnchorElement).href).toBe('https://example.org/b?page=2');

    const header = document.getElementById('kuzgun-search')!;
    const root = header.shadowRoot!;
    expect(root.textContent).toContain('Sonuçlar cihazınızda yerel olarak işlenir');
    expect(root.textContent).toContain('Kaynak: Google');
    expect(root.querySelector('input')!.value).toBe('kuzgun');
    expect(injectedCss()).toContain('#38BDF8');

    // Turning the look off is a setting, not a button inside the page.
    expect(root.querySelector('button')).toBeNull();
  });

  it("hides Google's own search box and frames only real results", () => {
    window.history.replaceState({}, '', '/search?q=kuzgun&udm=14');
    results();
    // Real markup: the page's search form sits in its own box above the results.
    const box = document.createElement('span');
    box.innerHTML = '<div><form action="/search"><textarea name="q"></textarea></form></div>';
    document.body.prepend(box);
    load(searchSource)(config());
    expect(box.style.display).toBe('none');
    expect(document.getElementById('rcnt')!.style.display).toBe('');
    // Empty wrappers between results must not turn into empty cards.
    expect(injectedCss()).toContain('#rso > div:has(a h3)');
  });

  it('dresses every result tab, offers the tabs itself and keeps Google’s own controls', () => {
    for (const [path, current, field] of [
      ['/search?q=a&udm=2', 'Görseller', 'udm=2'],
      ['/search?q=a&tbm=nws', 'Haberler', 'tbm=nws'],
      ['/search?q=a&udm=39', 'Shorts', 'udm=39'],
    ] as const) {
      window.history.replaceState({}, '', path);
      results();
      document.body.insertAdjacentHTML('beforeend', '<a id="own" href="/imgres?x=1&utm_source=g" data-ved="v">önizleme</a>');
      load(searchSource)(config());
      const root = document.getElementById('kuzgun-search')!.shadowRoot!;
      expect(document.getElementById('tads'), path).toBeNull();
      expect(root.querySelector('[aria-current]')!.textContent).toBe(current);
      const kind = root.querySelector<HTMLInputElement>('input[type="hidden"]')!;
      expect(`${kind.name}=${kind.value}`).toBe(field);
      expect(document.getElementById('own')!.getAttribute('data-ved')).toBe('v');
      document.getElementById('kuzgun-search')!.remove();
    }
  });

  it('leaves other paths and other sites untouched', () => {
    for (const [path, cfg] of [
      ['/maps?q=a', config()],
      ['/search?q=a', { search_hosts: [] }],
    ] as const) {
      window.history.replaceState({}, '', path);
      results();
      load(searchSource)(cfg);
      expect(document.getElementById('tads'), path).not.toBeNull();
      expect(document.getElementById('kuzgun-search'), path).toBeNull();
    }
  });
});

describe('forced dark mode', () => {
  const applied = () => document.getElementById('kuzgun-dark');

  it('switches on once and off again', () => {
    const dark = load(darkSource);
    expect(dark({ on: true })).toBe('on');
    expect(dark({ on: true })).toBe('on');
    expect(document.querySelectorAll('#kuzgun-dark')).toHaveLength(1);
    // The engine does the darkening; the script only sets the shade and never filters colours.
    expect(applied()!.textContent).toContain('#09090B');
    expect(applied()!.textContent).not.toMatch(/filter|color-scheme/);
    expect(dark({ on: false })).toBe('off');
    expect(applied()).toBeNull();
  });

  it('leaves a page that is already dark', () => {
    document.body.style.backgroundColor = 'rgb(10, 10, 12)';
    expect(load(darkSource)({ on: true })).toBe('dark');
    expect(applied()).toBeNull();
  });
});
