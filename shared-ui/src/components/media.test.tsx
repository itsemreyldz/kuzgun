import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MediaDrawer from './MediaDrawer';
import StationDrawer from './StationDrawer';
import BasketDrawer from './BasketDrawer';
import { bridge } from '../lib/bridge';
import { add, fromDrop, item } from '../lib/basket';
import { sentences } from '../lib/readAloud';
import { fit, sizeText } from '../lib/files';
import { arrowHead, rectOf } from '../lib/marks';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock, STATS } from '../test/bridgeMock';
import type { MediaPlayer, Tab } from '../lib/types';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const ui = () => useUI.getState();
const tab = (id: string, over: Partial<Tab> = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });

function unlocked(tabs: Tab[]) {
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs, activeTabId: tabs[0]!.id, stats: STATS });
}

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('media centre', () => {
  const player: MediaPlayer = { i: 0, video: true, paused: false, time: 65, duration: 130, src: '' };

  it('controls the players of every loaded tab', async () => {
    unlocked([tab('a'), tab('b'), tab('c', { asleep: true })]);
    b.paneTool.mockImplementation((async (id: string, name: string) => (name === 'media' ? (id === 'b' ? [player] : []) : true)) as typeof bridge.paneTool);
    b.mediaStreams.mockResolvedValue([]);
    render(<MediaDrawer />);
    const row = await screen.findByTestId('player');
    expect(row.textContent).toContain('1:05 / 2:10');
    expect(b.paneTool).not.toHaveBeenCalledWith('c', 'media');
    await userEvent.click(screen.getByRole('button', { name: 'Duraklat' }));
    expect(b.paneTool).toHaveBeenCalledWith('b', 'control', [0, 'pause']);
    await userEvent.click(screen.getByRole('button', { name: 'Küçük pencere' }));
    expect(b.paneTool).toHaveBeenCalledWith('b', 'control', [0, 'pip']);
  });

  it('saves what the page played, and says when ffmpeg is missing', async () => {
    unlocked([tab('a')]);
    b.paneTool.mockResolvedValue([]);
    b.mediaStreams.mockResolvedValue([{ url: 'https://cdn.example/list.m3u8', name: 'list.m3u8', playlist: true }]);
    b.mediaDownload.mockRejectedValue({ code: 'no_ffmpeg', message: 'x' });
    render(<MediaDrawer />);
    await userEvent.click(await screen.findByRole('button', { name: 'MP4 olarak indir' }));
    expect(b.mediaDownload).toHaveBeenCalledWith('a', 'https://a.example/', 'https://cdn.example/list.m3u8', '');
    await waitFor(() => expect(ui().toast).toContain('ffmpeg bulunamadı'));
  });

  it('remembers which pages of a tab played something', () => {
    unlocked([tab('a')]);
    ui().applyPaneEvent({ kind: 'media', id: 'a', url: 'https://a.example/' });
    ui().applyPaneEvent({ kind: 'media', id: 'a', url: 'https://a.example/' });
    expect(ui().mediaPages.a).toEqual(['https://a.example/']);
  });
});

describe('listening', () => {
  it('speaks in sentences short enough for the engine', () => {
    const parts = sentences(['Bir. İki. Üç.', 'x'.repeat(30)], 10);
    expect(parts.slice(0, 2)).toEqual(['Bir. İki.', 'Üç.']);
    expect(parts.slice(2).join('')).toBe('x'.repeat(30));
    expect(parts.every((p) => p.length <= 10)).toBe(true);
  });
});

describe('basket', () => {
  it('sorts links, pictures and text and keeps each once', () => {
    expect(item('https://a.example/foto.JPG?w=2')!.kind).toBe('image');
    expect(item('https://a.example/yazi')!.kind).toBe('link');
    expect(item('düz bir cümle https://a.example')!.kind).toBe('text');
    expect(item('   ')).toBeNull();
    expect(add(add([], ['a', 'a', 'b']), ['b']).map((i) => i.value)).toEqual(['a', 'b']);
    expect(fromDrop({ getData: (t: string) => (t === 'text/uri-list' ? '#c\r\nhttps://a.example/\r\n' : 'x') })).toEqual(['https://a.example/']);
    expect(fromDrop({ getData: (t: string) => (t === 'text/plain' ? 'seçili' : '') })).toEqual(['seçili']);
  });

  it('takes a right-click from a page and is emptied by panic', async () => {
    unlocked([tab('a')]);
    ui().applyPaneEvent({ kind: 'menu', id: 'a', action: 'basket', value: 'https://a.example/foto.png' });
    expect(ui().toast).toBe('Sepete eklendi.');
    render(<BasketDrawer />);
    expect(screen.getByTestId('basket-item').textContent).toContain('GÖRSEL');
    await act(async () => ui().setGhost(true));
    expect(ui().basket).toEqual([]);
  });
});

describe('file station', () => {
  it('joins documents in the shown order and offers pages for a single one', async () => {
    unlocked([tab('a')]);
    b.ffmpegReady.mockResolvedValue(false);
    b.pdfPages.mockResolvedValue(4);
    b.pdfMerge.mockResolvedValue('C:/x.pdf');
    render(<StationDrawer />);
    const input = screen.getByLabelText('PDF dosyalarını bırakın veya seçin');
    await userEvent.upload(input, new File(['one'], 'bir.pdf', { type: 'application/pdf' }));
    await screen.findByText('Belgede 4 sayfa var. Örnek: 1-3, 5');
    await userEvent.upload(input, new File(['two'], 'iki.pdf', { type: 'application/pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'iki.pdf: yukarı taşı' }));
    await userEvent.click(screen.getByRole('button', { name: 'Birleştir ve kaydet' }));
    await waitFor(() => expect(b.pdfMerge).toHaveBeenCalledWith([btoa('two'), btoa('one')]));
    expect(await screen.findByRole('button', { name: 'ffmpeg’i seç' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dosya seç ve dönüştür' }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps pictures within the asked size', () => {
    expect(fit(4000, 2000, 800)).toEqual([800, 400]);
    expect(fit(100, 50, 800)).toEqual([100, 50]);
    expect(fit(100, 50, 0)).toEqual([100, 50]);
    expect(sizeText(2_621_440)).toBe('2,5 MB');
  });
});

describe('screenshot marks', () => {
  it('works out boxes and arrow heads from a drag in any direction', () => {
    expect(rectOf({ pen: 'blur', x1: 50, y1: 40, x2: 10, y2: 20 })).toEqual({ x: 10, y: 20, w: 40, h: 20 });
    const [a, c] = arrowHead({ pen: 'arrow', x1: 0, y1: 0, x2: 100, y2: 0 }, 10);
    expect(a![0]).toBeLessThan(100);
    expect(Math.sign(a![1])).toBe(-Math.sign(c![1]));
  });
});
