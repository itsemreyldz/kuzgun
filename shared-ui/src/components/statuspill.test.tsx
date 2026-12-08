import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAi } from '../lib/aiState';
import { makeTab, resetUIForTests, useUI } from '../store';
import { resetBridgeMock } from '../test/bridgeMock';
import type { DownloadItem } from '../lib/types';
import { StatusPill } from './StatusPill';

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
