import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateCard } from './UpdateCard';
import { UpdateSettings } from './UpdateSettings';
import { StatusPill } from '../../components/StatusPill';
import { arrived, summary } from './notes';
import { bridge } from '../../lib/bridge';
import { resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const NOTES = '## Yenilikler\n\n- **Kuzgun** çubuğu\n- Yedekler\n- Daha hızlı\n- Dördüncü';
const update = { version: '2.1.0', current_version: '2.0.0', notes: NOTES, date: null, downloaded: true };

beforeEach(() => {
  resetUIForTests();
  resetBridgeMock();
  useUI.setState({ vault: makeVault() });
});

describe('the update card', () => {
  it('says which version, what is new, and installs on request', async () => {
    useUI.setState({ update });
    render(<UpdateCard />);
    const card = screen.getByRole('region', { name: 'Yeni Güncelleme Hazır (v2.1.0)' });
    expect(card).toHaveTextContent('Yenilikler · Kuzgun çubuğu · Yedekler');
    expect(card).not.toHaveTextContent('Dördüncü');
    await userEvent.click(within(card).getByRole('button', { name: 'Şimdi Güncelle ve Yeniden Başlat' }));
    expect(b.appUpdateInstall).toHaveBeenCalled();
  });

  it('stays away after "remind me later", and returns a day later', async () => {
    useUI.setState({ update });
    const view = render(<UpdateCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Sonra Hatırlat' }));
    expect(screen.queryByTestId('update-card')).toBeNull();
    useUI.setState({ updateHiddenUntil: Date.now() - 1, update: { ...update } });
    view.rerender(<UpdateCard />);
    expect(screen.getByTestId('update-card')).toBeInTheDocument();
  });

  it('shows a share of the download only when the size is known', () => {
    expect(arrived(50, 200)).toBe('%25');
    expect(arrived(3 * 1_048_576, null)).toBe('3.0 MB');
    expect(summary(null)).toEqual([]);
  });
});

describe('update settings', () => {
  it('chooses the channel', async () => {
    render(<UpdateSettings />);
    expect(screen.getByRole('radio', { name: 'Stable' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Beta' }));
    expect(b.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ beta_channel: true }));
  });

  it('offers the way back only when there is one, and asks first', async () => {
    b.appPreviousVersion.mockResolvedValue({ version: '2.0.0', restores_vault: true });
    render(<UpdateSettings />);
    await userEvent.click(await screen.findByRole('button', { name: 'Önceki sürüme dön (v2.0.0)' }));
    expect(b.appRollback).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toHaveTextContent('güncellemeden önceki haline döner');
    await userEvent.click(screen.getByRole('button', { name: 'Dön ve yeniden başlat' }));
    expect(b.appRollback).toHaveBeenCalled();
  });
});

describe('the status capsule', () => {
  it('names a waiting update and brings the card back', async () => {
    useUI.setState({ update, updateHiddenUntil: Date.now() + 60_000 });
    render(
      <>
        <StatusPill />
        <UpdateCard />
      </>,
    );
    expect(screen.queryByTestId('update-card')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Süren işler: 1' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Yeni Güncelleme Hazır (v2.1.0)' }));
    expect(screen.getByTestId('update-card')).toBeInTheDocument();
  });
});
