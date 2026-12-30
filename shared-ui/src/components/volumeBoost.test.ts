import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import volumeSource from '../../../core-vault/src/page_scripts/volume.js?raw';

/** A sound card that counts what is plugged into it. */
class FakeContext {
  static made = 0;
  static start = 'running';
  state = FakeContext.start;
  destination = {};
  gains: { gain: { value: number }; connect: (n: unknown) => void }[] = [];
  sources: unknown[] = [];
  resumed = 0;
  constructor() {
    FakeContext.made += 1;
  }
  createGain() {
    const g = { gain: { value: 1 }, connect: () => {} };
    this.gains.push(g);
    return g;
  }
  createMediaElementSource(el: unknown) {
    this.sources.push(el);
    return { connect: () => {} };
  }
  resume() {
    this.resumed += 1;
    this.state = 'running';
    return Promise.resolve();
  }
}

const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume')!;
const ownPlay = HTMLMediaElement.prototype.play;
// The script keeps its state in one closure per page; each test gets a fresh page.
const script = volumeSource.replace('{ value: set }', '{ value: set, configurable: true }');
const heard = (el: HTMLMediaElement) => own.get!.call(el) as number;
const kz = () => (window as unknown as { __kzVolume: (f: number) => void }).__kzVolume;
let context: FakeContext | null = null;
const playing = (src: string, crossOrigin: string | null = null) => {
  const video = document.body.appendChild(document.createElement('video'));
  video.setAttribute('src', src);
  if (crossOrigin !== null) video.crossOrigin = crossOrigin;
  Object.defineProperty(video, 'currentSrc', { value: video.src, configurable: true });
  video.volume = 0.8;
  return video;
};
const boost = async (factor: number) => {
  kz()(factor);
  await Promise.resolve(); // a context that had to be resumed first
};

beforeEach(() => {
  delete (window as unknown as { __kzVolume?: unknown }).__kzVolume;
  FakeContext.made = 0;
  FakeContext.start = 'running';
  vi.stubGlobal('AudioContext', function () {
    context = new FakeContext();
    return context;
  });
  (new Function(`return ${script}`)() as () => void)();
});
afterEach(() => {
  Object.defineProperty(HTMLMediaElement.prototype, 'volume', own);
  HTMLMediaElement.prototype.play = ownPlay;
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  context = null;
});

describe('turning a tab up past what the page asks for', () => {
  it('multiplies the sound by the factor, up to three, and leaves the page’s own volume alone', async () => {
    const video = playing('blob:http://localhost/clip');
    await boost(2.5);
    expect(context!.gains).toHaveLength(1);
    expect(context!.gains[0]!.gain.value).toBe(2.5);
    expect(video.volume).toBe(0.8);
    expect(heard(video)).toBeCloseTo(0.8);
    await boost(7);
    expect(context!.gains[0]!.gain.value).toBe(3);
  });

  it('boosts a page’s own media and a media stream, which can never be silenced by it', async () => {
    playing('http://localhost:3000/own.mp4');
    const live = document.body.appendChild(document.createElement('video'));
    Object.defineProperty(live, 'srcObject', { value: {}, configurable: true });
    await boost(2);
    expect(context!.sources).toHaveLength(2);
  });

  it('keeps media of another site at the page’s own level instead of turning it silent', async () => {
    const video = playing('https://cdn.other.example/clip.mp4');
    await boost(3);
    expect(context?.sources ?? []).toHaveLength(0);
    expect(heard(video)).toBeCloseTo(0.8);
  });

  it('boosts media of another site once the page asked for it with its permission headers', async () => {
    playing('https://cdn.other.example/clip.mp4', 'anonymous');
    await boost(3);
    expect(context!.sources).toHaveLength(1);
  });

  it('keeps an element it has taken over under the new level when the tab is turned back down', async () => {
    const video = playing('blob:http://localhost/clip');
    await boost(3);
    await boost(0.5);
    expect(context!.gains[0]!.gain.value).toBe(0.5);
    expect(video.volume).toBe(0.8);
    await boost(1);
    expect(context!.gains[0]!.gain.value).toBe(1);
    expect(context!.sources).toHaveLength(1); // one source per element, ever
  });

  it('does not touch the sound card at all while the tab is at or below the page’s own level', async () => {
    const video = playing('blob:http://localhost/clip');
    await boost(0.5);
    await boost(1);
    expect(FakeContext.made).toBe(0);
    expect(heard(video)).toBeCloseTo(0.8);
  });

  it('waits for a sound card that has to be woken, and takes the element over only once it runs', async () => {
    FakeContext.start = 'suspended';
    const video = playing('blob:http://localhost/clip');
    kz()(2);
    expect(context!.sources).toHaveLength(0);
    expect(heard(video)).toBeCloseTo(0.8); // never silent while waiting
    await Promise.resolve();
    await Promise.resolve();
    expect(context!.resumed).toBe(1);
    expect(context!.sources).toHaveLength(1);
    expect(context!.gains[0]!.gain.value).toBe(2);
  });

  it('keeps its own messages between frames away from the page, and leaves the page its own', async () => {
    await boost(1);
    const heardByPage: unknown[] = [];
    const page = (e: MessageEvent) => heardByPage.push(e.data);
    window.addEventListener('message', page);
    for (const data of [{ kuzgunVolumeAsk: true }, { kuzgunVolume: 2 }, { token: 'x' }, 'metin']) window.dispatchEvent(new MessageEvent('message', { data }));
    window.removeEventListener('message', page);
    expect(heardByPage).toEqual([{ token: 'x' }, 'metin']);
  });

  it('survives an element another script already took over', async () => {
    const video = playing('blob:http://localhost/clip');
    const failing = FakeContext.prototype.createMediaElementSource;
    FakeContext.prototype.createMediaElementSource = () => {
      throw new Error('already connected');
    };
    await expect(boost(2)).resolves.toBeUndefined();
    FakeContext.prototype.createMediaElementSource = failing;
    expect(heard(video)).toBeCloseTo(0.8);
  });
});
