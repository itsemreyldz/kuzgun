import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../../lib/bridge';
import type { PageFile } from '../../lib/types';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { PageFiles } from './PageFiles';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const files: PageFile[] = [
  { kind: 'image', url: 'https://cdn.example/foto.jpg', name: 'foto.jpg', host: 'cdn.example', width: 800, height: 600 },
  { kind: 'audio', url: 'https://cdn.example/ses.mp3', name: 'ses.mp3', host: 'cdn.example', width: 0, height: 0 },
];

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: 'https://a.example/' })], activeTabId: 'a' });
  vi.mocked(bridge).pageFiles.mockResolvedValue(files);
});

describe('files of the open page', () => {
  it('lists them only when asked and saves the chosen ones', async () => {
    vi.mocked(bridge).pageFilesSave.mockResolvedValue({ saved: 1, failed: 0 });
    const user = userEvent.setup();
    render(<PageFiles />);
    expect(bridge.pageFiles).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Sayfayı tara' }));
    expect(bridge.pageFiles).toHaveBeenCalledWith('a');
    expect(screen.getByText(/800×600/)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Klasöre kaydet (0)' });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /ses\.mp3/ }));
    await user.click(screen.getByRole('button', { name: 'Klasöre kaydet (1)' }));
    expect(bridge.pageFilesSave).toHaveBeenCalledWith('a', ['https://cdn.example/ses.mp3']);
    expect(useUI.getState().toast).toBe('1 dosya kaydedildi.');
  });

  it('can choose them all and says how many could not be saved', async () => {
    vi.mocked(bridge).pageFilesSave.mockResolvedValue({ saved: 1, failed: 1 });
    const user = userEvent.setup();
    render(<PageFiles />);
    await user.click(screen.getByRole('button', { name: 'Sayfayı tara' }));
    await user.click(screen.getByRole('checkbox', { name: 'Tümünü seç' }));
    await user.click(screen.getByRole('button', { name: 'Klasöre kaydet (2)' }));
    expect(useUI.getState().toast).toBe('1 dosya kaydedildi, 1 dosya kaydedilemedi.');
  });

  it('says so when the page has none, and starts over on another page', async () => {
    vi.mocked(bridge).pageFiles.mockResolvedValue([]);
    const user = userEvent.setup();
    const { rerender } = render(<PageFiles />);
    await user.click(screen.getByRole('button', { name: 'Sayfayı tara' }));
    expect(screen.getByText('Bu sayfada kaydedilebilecek görsel veya ses bulunamadı.')).toBeInTheDocument();
    useUI.setState({ tabs: [makeTab({ id: 'a', url: 'https://b.example/' })] });
    rerender(<PageFiles />);
    expect(screen.queryByText('Bu sayfada kaydedilebilecek görsel veya ses bulunamadı.')).toBeNull();
  });
});
