import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import { makeTab, resetUIForTests, useUI, VISIT_DELAY_MS } from '../../store';
import { scheduleVisit } from '../../store/effects';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import MemoryDrawer from './MemoryDrawer';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const open = (patch: { recall?: boolean; isPrivate?: boolean } = {}) => {
  const vault = makeVault();
  vault.data.settings.recall = patch.recall ?? true;
  vault.data.settings.save_history = true;
  useUI.setState({
    phase: 'unlocked',
    vault,
    tabs: [makeTab({ id: 'a', url: 'https://haber.example/yazi', isPrivate: !!patch.isPrivate })],
    activeTabId: 'a',
  });
};

const visit = async () => {
  vi.useFakeTimers();
  scheduleVisit('a');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(VISIT_DELAY_MS + 10);
  });
};

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  vi.mocked(bridge.recallCount).mockResolvedValue(12);
  vi.mocked(bridge.recallForget).mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('keeping pages', () => {
  it('keeps a page read in an ordinary tab', async () => {
    open();
    await visit();
    expect(bridge.recallKeep).toHaveBeenCalledWith('a');
  });

  it('keeps nothing from a private tab or while memory is off', async () => {
    open({ isPrivate: true });
    await visit();
    open({ recall: false });
    await visit();
    expect(bridge.recallKeep).not.toHaveBeenCalled();
  });
});

describe('the memory panel', () => {
  it('searches with the user’s time zone and opens a result in a new tab', async () => {
    open();
    vi.mocked(bridge.recallSearch).mockResolvedValue({
      semantic: false,
      hits: [{ url: 'https://kahve.example/', title: 'Kahve rehberi', snippet: '…su sıcaklığı…', seen_ms: 1 }],
    });
    render(<MemoryDrawer />);
    await screen.findByText(/12 sayfa/);
    fireEvent.change(screen.getByLabelText('Okuduklarınızda arayın'), { target: { value: 'dün kahve' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ara' }));
    expect(bridge.recallSearch).toHaveBeenCalledWith('dün kahve', -new Date().getTimezoneOffset());
    expect(await screen.findByText('…su sıcaklığı…')).toBeTruthy();
    expect(screen.getByText(/Arama sözcüklerle yapılıyor/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kahve rehberi' }));
    expect(useUI.getState().tabs.at(-1)?.url).toBe('https://kahve.example/');
  });

  it('says when nothing matches and removes one result on request', async () => {
    open();
    vi.mocked(bridge.recallSearch).mockResolvedValue({ semantic: true, hits: [] });
    render(<MemoryDrawer />);
    fireEvent.change(screen.getByLabelText('Okuduklarınızda arayın'), { target: { value: 'yok' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ara' }));
    expect(await screen.findByText('Eşleşen sayfa yok.')).toBeTruthy();
    vi.mocked(bridge.recallSearch).mockResolvedValue({ semantic: true, hits: [{ url: 'u', title: 'Eski', snippet: '', seen_ms: 1 }] });
    fireEvent.click(screen.getByRole('button', { name: 'Ara' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Eski sayfasını hafızadan sil' }));
    expect(bridge.recallForget).toHaveBeenCalledWith('u');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Eski' })).toBeNull());
  });

  it('erases everything only after a second, explicit press', async () => {
    open();
    render(<MemoryDrawer />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hafızayı sil' }));
    expect(bridge.recallClear).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Evet, hepsini sil' }));
    expect(bridge.recallClear).toHaveBeenCalled();
  });

  it('offers the switch when memory is off', async () => {
    open({ recall: false });
    render(<MemoryDrawer />);
    fireEvent.click(screen.getByRole('switch', { name: /Yerel hafıza/ }));
    await waitFor(() => expect(bridge.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ recall: true })));
  });
});
