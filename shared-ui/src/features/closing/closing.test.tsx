import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
import { bridge } from '../../lib/bridge';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import type { DownloadItem } from '../../lib/types';
import { useUI } from '../../store';
import { makeTab } from '../../store/model';
import { start, push } from '../draw/history';
import { keepDrawing } from '../draw/kept';
import { ClosingDialog } from './ClosingDialog';

const b = vi.mocked(bridge);
const file = (id: number, state: DownloadItem['state'], file_name = `dosya-${id}.pdf`): DownloadItem => ({ id, pane: 'a', file_name, host: 'site.example', received: 10, total: 10, state, parts: 0 }) as DownloadItem;
const ui = () => useUI.getState();

beforeEach(() => {
  resetBridgeMock();
  keepDrawing(null);
  vi.clearAllMocks();
  useUI.setState({ phase: 'unlocked', ghost: false, vault: makeVault(), downloads: [], closing: null, toast: null, offer: null, tabs: [], activeTabId: null });
});

describe('a finished download', () => {
  it('is announced once, with the way to keep it', async () => {
    b.downloadsList.mockResolvedValue([file(9001, 'active')]);
    await ui().refreshDownloads();
    expect(ui().toast).toBeNull();
    b.downloadsList.mockResolvedValue([file(9001, 'ready')]);
    await ui().refreshDownloads();
    expect(ui().toast).toBe('dosya-9001.pdf indi. Kaydetmezseniz kapanışta silinir.');
    b.downloadSave.mockResolvedValue('C:\\dosya-9001.pdf');
    act(() => ui().offer!.run());
    await waitFor(() => expect(b.downloadSave).toHaveBeenCalledWith(9001));
    useUI.setState({ toast: null });
    await ui().refreshDownloads();
    expect(ui().toast).toBeNull();
  });

  it('keeps the end of a long name, and counts several', async () => {
    b.downloadsList.mockResolvedValue([file(9002, 'ready', `${'uzun-'.repeat(20)}rapor.xlsx`)]);
    await ui().refreshDownloads();
    expect(ui().toast).toMatch(/^uzun-uzun-uzun-uzun-uzun…-?.*rapor\.xlsx indi\./);
    b.downloadsList.mockResolvedValue([file(9003, 'ready'), file(9004, 'ready')]);
    await ui().refreshDownloads();
    expect(ui().toast).toBe('2 dosya indi. Kaydetmezseniz kapanışta silinir.');
    // Five that arrive one after the other are one message, not five.
    b.downloadsList.mockResolvedValue([9003, 9004, 9005, 9006, 9007].map((id) => file(id, 'ready')));
    await ui().refreshDownloads();
    expect(ui().toast).toBe('5 dosya indi. Kaydetmezseniz kapanışta silinir.');
  });
});

describe('closing the window', () => {
  it('names what would be lost and stays when asked to', async () => {
    useUI.setState({ downloads: [file(1, 'active'), file(2, 'ready')] });
    render(<ClosingDialog />);
    act(() => ui().askClosing(2));
    expect(screen.getByRole('dialog', { name: 'Kapatmadan önce' })).toHaveTextContent('Süren veya kaydedilmemiş indirme: 2');
    // One file is still arriving: keeping the other is no full answer.
    expect(screen.queryByRole('button', { name: 'İndirileni kaydet ve kapat' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(b.closeStay).toHaveBeenCalled();
    expect(b.closeAnyway).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps every finished file and then closes', async () => {
    useUI.setState({ downloads: [file(3, 'ready'), file(4, 'ready'), file(5, 'saved')] });
    b.downloadSave.mockResolvedValue('C:\\x');
    render(<ClosingDialog />);
    act(() => ui().askClosing(2));
    await userEvent.click(screen.getByRole('button', { name: 'İndirileni kaydet ve kapat' }));
    await waitFor(() => expect(b.closeAnyway).toHaveBeenCalled());
    expect(b.downloadSave.mock.calls.map((c) => c[0])).toEqual([3, 4]);
  });

  it('does not close when a file could not be kept', async () => {
    useUI.setState({ downloads: [file(6, 'ready')] });
    b.downloadSave.mockRejectedValue({ code: 'io', message: 'disk full' });
    b.downloadsList.mockResolvedValue([file(6, 'ready')]);
    act(() => ui().askClosing(1));
    await ui().keepAndClose();
    expect(b.closeAnyway).not.toHaveBeenCalled();
    expect(ui().closing).toBeNull();
    expect(ui().toast).toBeTruthy();
  });

  it('names nothing on the lock screen but the number, and asks nothing behind the panic screen', () => {
    useUI.setState({ phase: 'locked', downloads: [] });
    act(() => ui().askClosing(3));
    expect(ui().closing).toEqual(['Süren veya kaydedilmemiş indirme: 3']);
    useUI.setState({ phase: 'unlocked', ghost: true, closing: null });
    act(() => ui().askClosing(3));
    expect(ui().closing).toBeNull();
    expect(b.closeAnyway).toHaveBeenCalled();
  });

  it('asks about many tabs without saying that they are lost', async () => {
    useUI.setState({ downloads: [], tabs: Array.from({ length: 12 }, (_, i) => makeTab({ id: `t${i}`, url: 'https://a.example/' })) });
    render(<ClosingDialog />);
    act(() => ui().askClosing(0));
    expect(screen.getByRole('dialog')).toHaveTextContent('12 sekme açık. Normal sekmeler sonraki açılışta geri açılabilir');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('kaybolur');
    await userEvent.click(screen.getByRole('button', { name: 'Yine de kapat' }));
    expect(b.closeAnyway).toHaveBeenCalled();
  });

  it('tells the shell ahead of time about a drawing nobody saved', () => {
    const empty = start({ w: 10, h: 10, items: [] } as never);
    keepDrawing({ history: empty, name: 'boş' });
    expect(b.closeHolds).not.toHaveBeenCalled();
    keepDrawing({ history: push(empty, { w: 10, h: 10, items: [{}] } as never), name: 'çizim' });
    expect(b.closeHolds.mock.calls).toEqual([[true]]);
    keepDrawing(null);
    expect(b.closeHolds.mock.calls).toEqual([[true], [false]]);
  });
});
