import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAi } from '../lib/aiState';
import { makeTab, resetUIForTests, useUI } from '../store';
import { resetBridgeMock } from '../test/bridgeMock';
import type { DownloadItem } from '../lib/types';
import { StatusPill } from './StatusPill';
import { ModuleBoundary } from './ModuleBoundary';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const file = (over: Partial<DownloadItem> = {}): DownloadItem => ({
  id: 1,
  pane: 'a',
  file_name: 'rapor.pdf',
  host: 'a.example',
  received: 30,
  total: 120,
  state: 'active',
  ...over,
});

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useAi.setState({ busy: null, captionsTab: null });
});

describe('module boundary', () => {
  it('replaces a broken module with a card that starts it again', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    function Fragile() {
      if (broken) throw new Error('boom');
      return <p>çalışıyor</p>;
    }
    const user = userEvent.setup();
    render(
      <>
        <p>kabuk</p>
        <ModuleBoundary>
          <Fragile />
        </ModuleBoundary>
      </>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Bu bölüm beklenmedik biçimde durdu');
    expect(screen.getByText('kabuk')).toBeInTheDocument();
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Modülü Yeniden Başlat' }));
    expect(screen.getByText('çalışıyor')).toBeInTheDocument();
    quiet.mockRestore();
  });
});

describe('tray menu', () => {
  it('opens a tab or the private window, and does nothing behind the panic screen', () => {
    useUI.setState({ phase: 'unlocked', tabs: [makeTab({ id: 'a' })], activeTabId: 'a' });
    useUI.getState().fromTray('new-tab');
    expect(useUI.getState().tabs).toHaveLength(2);
    useUI.getState().fromTray('private');
    expect(useUI.getState().space).toBe('ghost');
    useUI.setState({ ghost: true });
    const before = useUI.getState().tabs.length;
    useUI.getState().fromTray('new-tab');
    expect(useUI.getState().tabs).toHaveLength(before);
  });

  it('is ignored while the vault is closed', () => {
    useUI.setState({ phase: 'locked', tabs: [] });
    useUI.getState().fromTray('new-tab');
    expect(useUI.getState().tabs).toHaveLength(0);
  });
});

describe('status pill', () => {
  it('is not there while nothing is going on', () => {
    useUI.setState({ tabs: [makeTab({ id: 'a' })], downloads: [file({ state: 'saved' })] });
    const { container } = render(<StatusPill />);
    expect(container).toBeEmptyDOMElement();
  });

  it('follows a download and lists everything else on click', async () => {
    useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://a.example/', title: 'Şarkı', playing: true })], downloads: [file()] });
    const user = userEvent.setup();
    render(<StatusPill />);
    const pill = screen.getByRole('button', { name: 'Süren işler: 2' });
    expect(pill).toHaveTextContent('İniyor %25 • rapor.pdf');

    act(() => useAi.setState({ busy: 'Sayfa özetleniyor…' }));
    expect(screen.getByRole('button', { name: 'Süren işler: 3' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Süren işler: 3' }));
    expect(screen.getByRole('menuitem', { name: 'Sayfa özetleniyor…' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Ses çalıyor • Şarkı' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: /rapor\.pdf/ }));
    expect(useUI.getState().panel).toBe('downloads');
  });

  it('does not offer to switch off a game it found by itself', async () => {
    useUI.setState({ tabs: [makeTab({ id: 'a' })], pulse: { active: true, manual: false, detected: true } });
    const user = userEvent.setup();
    render(<StatusPill />);
    await user.click(screen.getByRole('button', { name: 'Süren işler: 1' }));
    expect(screen.getByRole('menuitem', { name: 'Oyun modu açık' })).toBeDisabled();
  });
});
