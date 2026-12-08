import { afterEach, describe, expect, it, vi } from 'vitest';
import source from '../../../core-vault/src/page_scripts/extract.js?raw';

interface Extract {
  kind: 'article' | 'video';
  title: string;
  channel: string;
  description: string;
  transcript: string;
  text: string;
}

/** The script is one expression that resolves to what it found, as the shell evaluates it. */
const run = (): Promise<Extract> => new Function(`return ${source}`)() as Promise<Extract>;

/** How the shell calls it when nothing may be requested (summarize::extract_quietly). */
const quietly = (): Promise<Extract> => new Function(`return ${source.trimEnd().replace(/;$/, '').replace(/\(\)$/, '')}(true)`)() as Promise<Extract>;

const at = (url: string) => vi.stubGlobal('location', new URL(url));

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.body.className = '';
  delete (window as { ytInitialPlayerResponse?: unknown }).ytInitialPlayerResponse;
  vi.unstubAllGlobals();
});

describe('reading a page', () => {
  it('leaves out menus, footers, cookie boxes, buttons and hidden things', async () => {
    at('https://haber.example/a');
    document.body.className = 'cookie-banner-open';
    document.body.innerHTML = `
      <header><a href="/">Ana sayfa</a></header>
      <nav><a>Gündem</a></nav>
      <div id="cookie-consent"><p>Çerez kullanıyoruz.</p></div>
      <div role="navigation">Gezinme</div>
      <article>
        <h1>Başlık</h1>
        <p>İlk paragraf burada.</p>
        <button>Paylaş</button>
        <div style="display:none">Gizli metin</div>
        <span aria-hidden="true">Süs</span>
        <p>İkinci <b>kalın</b>laşan paragraf.</p>
      </article>
      <aside>Reklam</aside>
      <footer><a>Hakkında</a><a>Basın</a><a>Telif</a></footer>
      <div role="contentinfo">Alt bilgi</div>`;
    const found = await run();
    expect(found.kind).toBe('article');
    expect(found.text.split('\n')).toEqual(['Başlık', 'İlk paragraf burada.', 'İkinci kalınlaşan paragraf.']);
  });

  it('never glues neighbouring links or blocks into one word', async () => {
    at('https://liste.example/');
    document.body.innerHTML = '<div><a>Hakkında</a><a>Basın</a><a>Telif</a>.<div>Yeni satır</div>Sonrası</div>';
    expect((await run()).text).toBe('Hakkında Basın Telif.\nYeni satır\nSonrası');
  });

  it('reads a video page by its title, channel, description and captions', async () => {
    at('https://www.youtube.com/watch?v=abc123');
    (window as { ytInitialPlayerResponse?: unknown }).ytInitialPlayerResponse = {
      videoDetails: { videoId: 'abc123', title: 'Kuzgunlar nasıl öğrenir', author: 'Kuş Kanalı', shortDescription: 'Bu videoda kuzgunlar anlatılıyor.' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=abc123', languageCode: 'tr' }] } },
    };
    const fetched = vi.fn(async () => new Response(JSON.stringify({ events: [{ segs: [{ utf8: 'Merhaba ' }, { utf8: 'dostlar.' }] }, { segs: [{ utf8: '\n' }] }, { segs: [{ utf8: 'Bugün kuzgunlar.' }] }] })));
    vi.stubGlobal('fetch', fetched);
    document.body.innerHTML = '<footer><a>Hakkında</a><a>Basın</a></footer>';
    const found = await run();
    expect(fetched).toHaveBeenCalledWith('https://www.youtube.com/api/timedtext?v=abc123&fmt=json3', expect.anything());
    expect(found).toMatchObject({
      kind: 'video',
      title: 'Kuzgunlar nasıl öğrenir',
      channel: 'Kuş Kanalı',
      description: 'Bu videoda kuzgunlar anlatılıyor.',
      transcript: 'Merhaba dostlar. Bugün kuzgunlar.',
      text: '',
    });
  });

  it('does not take the previous video’s details after moving within the site', async () => {
    at('https://www.youtube.com/watch?v=new');
    (window as { ytInitialPlayerResponse?: unknown }).ytInitialPlayerResponse = { videoDetails: { videoId: 'old', title: 'Eski' } };
    document.title = 'Yeni video - YouTube';
    const found = await run();
    expect(found.title).toBe('Yeni video');
    expect(found.description).toBe('');
  });

  it('manages without captions when they cannot be fetched', async () => {
    at('https://www.youtube.com/watch?v=x');
    (window as { ytInitialPlayerResponse?: unknown }).ytInitialPlayerResponse = {
      videoDetails: { videoId: 'x', title: 'T' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=x' }] } },
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('')));
    expect((await run()).transcript).toBe('');
  });

  it('asks for nothing when reading quietly', async () => {
    at('https://www.youtube.com/watch?v=abc123');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    (window as { ytInitialPlayerResponse?: unknown }).ytInitialPlayerResponse = {
      videoDetails: { videoId: 'abc123', title: 'Kuzgunlar', author: 'Kanal', shortDescription: 'Anlatım.' },
      captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: 'tr', baseUrl: 'https://www.youtube.com/api/timedtext?v=abc123' }] } },
    };
    const found = await quietly();
    expect(found).toMatchObject({ title: 'Kuzgunlar', description: 'Anlatım.', transcript: '' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
