import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import HealthPage from './HealthPage';
import { AddressBar } from '../../components/AddressBar';
import { bridge } from '../../lib/bridge';
import { clearFaults, recentFaults, recordFault } from '../../lib/faults';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const tab = (id: string, over = {}) => makeTab({ id, url: `https://${id}.example/`, title: id, ...over });
const process = (kind: 'shell' | 'renderer', memory: number, tabs: string[] = []) => ({ pid: memory, kind, memory: memory * 1_048_576, cpu: 1.5, tabs });

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  clearFaults();
  b.extensionsList.mockResolvedValue({ running: false, items: [] });
  useUI.setState({ vault: makeVault(), tabs: [tab('bir'), tab('iki'), tab('durum', { url: '', view: 'health' })], activeTabId: 'durum' });
});

describe('the health page', () => {
  it('shows what tabs and the engine use, counting a shared process once', async () => {
    b.healthSnapshot.mockResolvedValue({ processes: [process('renderer', 100, ['bir', 'iki']), process('shell', 40)], agents: [] });
    render(<HealthPage />);
    const tabs = await screen.findByRole('region', { name: 'Sekmeler' });
    expect(await within(tabs).findAllByText('100 MiB ayrılmış özel bellek, %1,5 işlemci (2 sekme ortak)')).toHaveLength(2);
    expect(screen.getByTestId('health-total')).toHaveTextContent('Toplam: 140 MiB ayrılmış özel bellek, %3 işlemci');
    expect(screen.getByRole('region', { name: 'Motor ve çekirdek' })).toHaveTextContent('KUZGUN çekirdeği40 MiB ayrılmış özel bellek');
  });

  it('puts a tab to sleep and stops background work with one click', async () => {
    b.healthSnapshot.mockResolvedValue({ processes: [], agents: ['model', 'proxy'] });
    render(<HealthPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Uyut: bir' }));
    expect(useUI.getState().tabs.find((t) => t.id === 'bir')?.asleep).toBe(true);
    expect(screen.queryByRole('button', { name: 'Uyut: bir' })).toBeNull();

    await userEvent.click(await screen.findByRole('button', { name: 'Durdur: Yerel model motoru' }));
    expect(b.healthStop).toHaveBeenCalledWith('model');
    expect(screen.queryByRole('button', { name: /DNS/ })).toBeNull();
  });

  it('measures only while it is on screen', async () => {
    vi.useFakeTimers();
    try {
      const view = render(<HealthPage />);
      await act(() => vi.advanceTimersByTimeAsync(10));
      await act(() => vi.advanceTimersByTimeAsync(3000));
      const calls = b.healthSnapshot.mock.calls.length;
      expect(calls).toBeGreaterThan(1);
      view.unmount();
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(b.healthSnapshot).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the report, built from this run’s errors, before it can be saved', async () => {
    recordFault('module', new TypeError('x is not a function'));
    render(<HealthPage />);
    expect(screen.queryByRole('button', { name: 'Dosyaya kaydet' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Raporu göster' }));
    expect(b.healthReport).toHaveBeenCalledWith([{ place: 'module', kind: 'TypeError', message: 'x is not a function' }]);
    expect(await screen.findByTestId('report')).toHaveTextContent('KUZGUN error report');
    await userEvent.click(screen.getByRole('button', { name: 'Dosyaya kaydet' }));
    expect(b.healthReportSave).toHaveBeenCalled();
  });

  it('keeps only the latest errors', () => {
    for (let i = 0; i < 30; i++) recordFault('window', `hata ${i}`);
    expect(recentFaults()).toHaveLength(20);
    expect(recentFaults()[19]?.message).toBe('hata 29');
  });
});

describe('typing a KUZGUN address', () => {
  it('opens the page instead of searching for it', async () => {
    useUI.setState({ tabs: [tab('bir')], activeTabId: 'bir' });
    render(<AddressBar />);
    const input = screen.getByRole('combobox');
    await userEvent.clear(input);
    await userEvent.type(input, 'kuzgun://health{Enter}');
    expect(useUI.getState().tabs.some((t) => t.view === 'health')).toBe(true);
    expect(b.shieldCheck).not.toHaveBeenCalled();
  });
});
