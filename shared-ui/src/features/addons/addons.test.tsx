import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AddonsDrawer from './AddonsDrawer';
import Prices from './Prices';
import Feeds from './Feeds';
import Leaks from './Leaks';
import Market from './Market';
import Tunnel from './Tunnel';
import { routeOf, setTabTunnel, spaceTunnel } from './tunnelRoute';
import { buildSpecs, panes } from '../../lib/panes';
import { sessionOf } from '../../store/model';
import { measure, toHex, toHsl } from './designMath';
import designScript from '../../../../core-vault/src/addons/design.js?raw';
import { resetFocusForTests, startFocus, useFocus } from './focusSession';
import { NOISES, samples } from './noise';
import { lookAtPrice } from './priceLook';
import pricesScript from '../../../../core-vault/src/addons/prices.js?raw';
import citeScript from '../../../../core-vault/src/addons/cite.js?raw';
import trapsScript from '../../../../core-vault/src/addons/traps.js?raw';
import { cardsFrom, parseCards, toCsv } from './flash';
import { format, parseName } from './citeFormat';
import { resetAddonsForTests, useAddons } from './state';
import type { Source } from './types';
import { bridge } from '../../lib/bridge';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const none = { on: [] as string[], sources: [], cards: [], prices: [], blocked: [], read: [], holdings: [], strip: false, tunnels: [], space_tunnels: {} };

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  resetAddonsForTests();
  resetFocusForTests();
});

const article: Source = {
  url: 'https://dergi.example/y',
  title: 'Kuzgunların belleği',
  authors: ['Ayşe Nur Yılmaz', 'Demir, Can'],
  published: '2025-03-05',
  accessed: '2026-12-08',
  site: 'Dergi',
  journal: 'Kuş Bilimi',
  volume: '12',
  issue: '3',
  pages: '45-60',
  publisher: '',
  doi: '10.1000/xyz',
};

describe('citations', () => {
  it('reads names written either way', () => {
    expect(parseName('Ada Lovelace')).toEqual({ given: 'Ada', family: 'Lovelace' });
    expect(parseName('Lovelace, Ada')).toEqual({ given: 'Ada', family: 'Lovelace' });
  });

  it('formats a journal article in four styles', () => {
    expect(format(article, 'APA')).toBe('Yılmaz, A. N., & Demir, C. (2025, March 5). Kuzgunların belleği. Kuş Bilimi, 12(3), 45-60. https://doi.org/10.1000/xyz');
    expect(format(article, 'MLA')).toBe('Yılmaz, Ayşe Nur, and Can Demir. "Kuzgunların belleği." Kuş Bilimi, vol. 12, no. 3, 5 Mar. 2025, pp. 45-60, https://doi.org/10.1000/xyz. Accessed 8 Dec. 2026.');
    expect(format(article, 'IEEE')).toBe('A. N. Yılmaz and C. Demir, "Kuzgunların belleği," Kuş Bilimi, vol. 12, no. 3, pp. 45-60, Mar. 5, 2025. doi: 10.1000/xyz.');
    expect(format(article, 'BibTeX')).toContain('@article{yilmaz2025kuzgunlarin,\n  author = {Yılmaz, Ayşe Nur and Demir, Can}');
    expect(format(article, 'BibTeX')).toContain('pages = {45--60}');
  });

  it('copes with a page that names nobody and no date', () => {
    const page: Source = { ...article, authors: [], published: '', journal: '', volume: '', issue: '', pages: '', doi: '' };
    expect(format(page, 'APA')).toBe('Kuzgunların belleği. (n.d.). Dergi. https://dergi.example/y');
    expect(format(page, 'BibTeX')).toMatch(/^@misc\{dergikuzgunlarin,/);
  });
});

describe('flashcards', () => {
  it('blanks a figure or a name, and gives nothing for chatter', () => {
    const cards = cardsFrom('Dünyanın en yüksek dağı olan zirve 8849 metre yüksekliğindedir. Bu eseri yıllar sonra Orhan Pamuk yeniden yorumlamıştır. Evet, öyle.');
    expect(cards).toEqual([
      { front: 'Dünyanın en yüksek dağı olan zirve _____ metre yüksekliğindedir.', back: '8849' },
      { front: 'Bu eseri yıllar sonra _____ yeniden yorumlamıştır.', back: 'Orhan Pamuk' },
    ]);
    expect(cardsFrom('kısa')).toEqual([]);
  });

  it('takes only question | answer lines from a model', () => {
    expect(parseCards('Elbette!\n1. Başkent neresi? | Ankara\n- bozuk satır')).toEqual([{ front: 'Başkent neresi?', back: 'Ankara' }]);
  });

  it('writes a CSV a spreadsheet will not run', () => {
    expect(toCsv([{ front: '=1+1', back: 'a "b"', url: '' }])).toBe('"\'=1+1","a ""b""",""\r\n');
  });
});

describe('page scripts', () => {
  const run = (source: string) => new Function(`return (
${source}
)`)();

  it('finds a box the page ticked, a renewal and a countdown', () => {
    document.body.innerHTML = `
      <label><input type="checkbox" checked> E-bülten ve kampanya iletisi almak istiyorum</label>
      <label><input type="checkbox" checked> Beni hatırla</label>
      <p>Aboneliğiniz iptal edilene kadar her ay otomatik olarak yenilenir.</p>
      <div>Kalan süre: 04:59</div>
      <p style="display:none">Only 2 left</p>`;
    expect(run(trapsScript).map((f: { kind: string }) => f.kind)).toEqual(['preticked', 'renewal', 'countdown']);
  });

  it('reads what an article says about itself', () => {
    document.head.innerHTML = `<title>Sekme</title><meta name="citation_title" content="Asıl başlık"><meta name="citation_author" content="Yılmaz, Ayşe">
      <meta name="citation_publication_date" content="2025/3/5"><meta name="citation_doi" content="doi:10.1000/xyz">`;
    expect(run(citeScript)).toMatchObject({ title: 'Asıl başlık', authors: ['Yılmaz, Ayşe'], published: '2025-03-05', doi: '10.1000/xyz' });
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });
});

describe('price radar', () => {
  const found = { verdict: { kind: 'inflated' as const, highest: 1000, days: 10 }, tracked: { url: 'https://magaza.example/u', name: 'Kulaklık', currency: 'TRY', seen: [{ day: 1, price: 900, claimed: 1500 }] } };

  it('looks once after a load, never for a private tab, and warns', async () => {
    vi.useFakeTimers();
    b.addonPriceLook.mockResolvedValue(found);
    useUI.setState({ tabs: [{ id: 'a', url: 'https://magaza.example/u', isPrivate: false }, { id: 'g', url: 'https://magaza.example/u', isPrivate: true }] as never });
    lookAtPrice('a');
    lookAtPrice('a');
    lookAtPrice('g');
    await vi.advanceTimersByTimeAsync(2500);
    expect(b.addonPriceLook.mock.calls).toEqual([['a']]);
    expect(useUI.getState().toast).toContain('göründüğü gibi olmayabilir');
    vi.useRealTimers();
  });

  it('never records a private tab from the panel either', async () => {
    useUI.setState({ tabs: [{ id: 'g', url: 'https://magaza.example/u', isPrivate: true }] as never, activeTabId: 'g' });
    render(<Prices />);
    expect(await screen.findByText('Gizli sekmede fiyat kaydedilmez.')).toBeInTheDocument();
    expect(b.addonPriceLook).not.toHaveBeenCalled();
  });

  it('reads the shop page in the shape the shell expects', () => {
    document.head.innerHTML = '<script type="application/ld+json">{"@type":"Product","name":"Kulaklık","offers":{"price":"899.90","priceCurrency":"TRY"}}</script>';
    document.body.innerHTML = '<del>1.499,00 TL</del>';
    expect(new Function(`return (\n${pricesScript}\n)`)()).toMatchObject({ title: 'Kulaklık', price: '899.90', currency: 'TRY', claimed: '1.499,00 TL' });
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });
});

describe('deep focus', () => {
  it('holds the closed tabs, then lets them go at the break', async () => {
    vi.useFakeTimers();
    useUI.setState({ phase: 'unlocked', tabs: [{ id: 'a', url: 'https://x.com/', error: null }, { id: 'b', url: 'https://a.example/', error: null }] as never, dockLive: ['https://x.com/m'], dockOpen: 'https://x.com/m' });
    b.addonFocusStart.mockResolvedValue({ until_ms: Date.now() + 60_000, closed: [true, false, true] });
    await startFocus(1);
    expect(b.addonFocusStart).toHaveBeenCalledWith(1, ['https://x.com/', 'https://a.example/', 'https://x.com/m']);
    expect(useUI.getState().tabs.map((t) => t.error?.code)).toEqual(['focus', undefined]);
    expect(useUI.getState().dockOpen).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(useFocus.getState().phase).toBe('break');
    expect(useUI.getState().tabs[0]!.error).toBeNull();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(useFocus.getState().phase).toBe('idle');
    vi.useRealTimers();
  });

  it('ends with the lock', async () => {
    useUI.setState({ phase: 'unlocked', tabs: [], dockLive: [] });
    b.addonFocusStart.mockResolvedValue({ until_ms: Date.now() + 60_000, closed: [] });
    await startFocus(1);
    useUI.setState({ phase: 'locked' });
    expect(useFocus.getState().phase).toBe('idle');
  });

  it('makes noise within range that loops without a step', () => {
    let n = 0;
    const random = () => ((n = (n * 16807 + 1) % 2147483647) % 1000) / 1000;
    for (const kind of NOISES) {
      const out = samples(kind, 4000, random);
      expect(out.every((v) => v >= -1 && v <= 1)).toBe(true);
      expect(Math.abs(out[3999]! - out[0]!)).toBeLessThan(1e-3);
    }
  });
});

describe('feeds and design', () => {
  it('lists newest first and marks what is opened', async () => {
    const user = userEvent.setup();
    useUI.setState({ vault: makeVault({ feeds: [{ url: 'https://a.example/rss', title: 'Haber' }], addons: { on: ['feeds'] } }), news: { failed: [], items: [
      { feed: 'Haber', title: 'Eski', url: 'https://a.example/1', published: 'Mon, 07 Dec 2026 10:00:00 GMT' },
      { feed: 'Haber', title: 'Yeni', url: 'https://a.example/2', published: '2026-12-08T09:00:00Z' },
    ] } });
    b.addonFeedRead.mockResolvedValue({ ...none, read: ['https://a.example/2'] });
    render(<Feeds />);
    const list = screen.getByRole('list', { name: 'Başlıklar' });
    expect(list.textContent).toMatch(/Yeni.*Eski/);
    await user.click(within(list).getByRole('button', { name: /Yeni/ }));
    expect(b.addonFeedRead).toHaveBeenCalledWith(['https://a.example/2']);
    expect(useUI.getState().tabs.at(-1)?.url).toBe('https://a.example/2');
  });

  it('names colours and measures in the page’s own pixels', () => {
    expect(toHex(16, 185, 129)).toBe('#10B981');
    expect(toHsl(16, 185, 129)).toBe('hsl(160, 84%, 39%)');
    expect(toHsl(128, 128, 128)).toBe('hsl(0, 0%, 50%)');
    expect(measure({ x: 0, y: 0 }, { x: 60, y: 80 }, 2)).toEqual({ width: 30, height: 40, length: 50 });
  });

  it('collects the type and colours a page uses', () => {
    document.body.innerHTML = '<p style="font-family: Inter; font-size: 16px; font-weight: 700; color: rgb(1, 2, 3)">bir</p><p style="display: none; color: red">gizli</p>';
    const found = new Function(`return (\n${designScript}\n)`)();
    expect(found.fonts[0]).toEqual({ key: 'Inter · 16px · 700', uses: 1 });
    expect(found.colors.map((c: { key: string }) => c.key)).toContain('rgb(1, 2, 3)');
    expect(found.colors.map((c: { key: string }) => c.key)).not.toContain('rgb(255, 0, 0)');
    document.body.innerHTML = '';
  });
});

describe('market and leaks', () => {
  const quotes = [{ asset: 'fx' as const, symbol: 'USD', lira: 40, change: null }, { asset: 'crypto' as const, symbol: 'bitcoin', lira: 2_400_000, change: -1.5 }];

  it('values what is held and adds with a comma decimal', async () => {
    const user = userEvent.setup();
    useAddons.setState({ data: { ...none, holdings: [{ asset: 'fx', symbol: 'USD', amount: 100, cost: 3000 }] } });
    b.addonMarket.mockResolvedValue({ date: '12/08/2026', quotes, worth: 4000, paid: 3000, worth_of_paid: 4000, failed: ['XAU'] });
    b.addonHoldingsSet.mockResolvedValue(none);
    render(<Market />);
    expect(await screen.findByTestId('portfolio')).toHaveTextContent('+33.33%');
    expect(screen.getByText(/Okunamayan: XAU/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Simge (USD, BTC, THYAO.IS)'), 'eur');
    await user.type(screen.getByLabelText('Miktar (yalnız izlemek için boş)'), '2,5');
    await user.click(screen.getByRole('button', { name: 'Ekle' }));
    expect(b.addonHoldingsSet.mock.calls[0]![0].at(-1)).toEqual({ asset: 'fx', symbol: 'eur', amount: 2.5, cost: 0 });
  });

  it('says which passwords were seen, never showing one', async () => {
    const user = userEvent.setup();
    b.passwordsHealth.mockResolvedValue([]);
    b.addonLeaks.mockResolvedValue({ checked: 3, unchecked: 0, found: [{ id: '1', title: 'Site', username: 'ada', seen: 7 }] });
    render(<Leaks />);
    await user.click(screen.getByRole('button', { name: 'Kayıtlı parolaları denetle' }));
    expect(await screen.findByRole('list', { name: 'Sızmış parolalar' })).toHaveTextContent('7 kez');
  });
});

describe('tab tunnels', () => {
  const tor = { id: 't1', name: 'Tor', address: 'socks5://127.0.0.1:9050' };
  const open = (space_tunnels: Record<string, string> = {}) => {
    useUI.setState({ phase: 'unlocked', space: 'daily', tabs: [], activeTabId: null, vault: makeVault({ addons: { on: ['tunnel'], space_tunnels } }) });
    return useUI.getState().newTab({ url: 'https://a.example/', tunnel: 't1' });
  };
  const tabs = () => useUI.getState().tabs;

  it('carries the tunnel to links, reopening and the saved session', () => {
    const first = open();
    const link = useUI.getState().newTab({ url: 'https://b.example/', from: first, after: first });
    expect(tabs().find((t) => t.id === link)?.tunnel).toBe('t1');
    expect(useUI.getState().newTab({}) && tabs().at(-1)?.tunnel).toBeUndefined();
    expect(sessionOf(tabs()).filter((t) => t.tunnel === 't1')).toHaveLength(2);
    useUI.getState().closeTab(link);
    useUI.getState().reopenTab();
    expect(tabs().find((t) => t.url === 'https://b.example/')?.tunnel).toBe('t1');
  });

  it('is not snoozed, as a woken tab would lose its route', async () => {
    const first = open();
    await useUI.getState().snooze(first, Date.now() + 60_000);
    expect(b.snoozeTab).not.toHaveBeenCalled();
    expect(useUI.getState().toast).toBe('Tünelli sekme ertelenemez.');
  });

  it('changes a route by opening the page in a new tab', () => {
    const first = open();
    setTabTunnel(first, '');
    expect(tabs().map((t) => [t.url, t.tunnel])).toEqual([['https://a.example/', undefined]]);
    expect(tabs()[0]!.id).not.toBe(first);
  });

  it('sends a work space’s tunnel with every page in it', () => {
    open({ daily: 't1' });
    expect(spaceTunnel(useUI.getState())).toBe('t1');
    expect(routeOf(useUI.getState(), {})).toBe('t1');
    expect(routeOf(useUI.getState(), { tunnel: 't2' })).toBe('t2');
    panes.setTabs([{ id: 'x', url: 'https://a.example/', isPrivate: false, tunnel: 't1' }]);
    expect(buildSpecs()[0]).toMatchObject({ tunnel: 't1' });
    panes.reset();
  });

  it('offers Tor and shows a routing whose tunnel is gone', async () => {
    const user = userEvent.setup();
    open({ daily: 'gone' });
    useAddons.setState({ data: { ...none, on: ['tunnel'] } });
    b.addonTunnelsSet.mockResolvedValue({ ...none, on: ['tunnel'], tunnels: [tor] });
    render(<Tunnel />);
    expect(screen.getByLabelText('Çalışma alanının tüneli')).toHaveDisplayValue('Silinmiş tünel');
    await user.click(screen.getByRole('button', { name: 'Tor ekle' }));
    expect(b.addonTunnelsSet.mock.calls[0]![0]).toMatchObject([{ name: 'Tor', address: 'socks5://127.0.0.1:9050' }]);
  });
});

describe('add-on panel', () => {
  it('shows a tool only once it is switched on', async () => {
    const user = userEvent.setup();
    b.addonsGet.mockResolvedValue(none);
    b.addonsSet.mockResolvedValue({ ...none, on: ['traps'] });
    useAddons.setState({ open: 'traps' });
    render(<AddonsDrawer />);
    const list = await screen.findByTestId('addon-list');
    expect(list).toHaveTextContent('Tuzak avcısı');
    await user.click(screen.getByRole('switch', { name: 'Tuzak avcısı' }));
    expect(b.addonsSet).toHaveBeenCalledWith('traps', true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Bu sayfayı tara' })).toBeDisabled());
  });
});
