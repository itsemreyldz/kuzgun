import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ModelHub from './ModelHub';
import { bridge, type HubStatus } from '../../lib/bridge';
import { resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const model = (id: string, patch: Partial<HubStatus['models'][number]> = {}) => ({ id, name: id, license: 'Apache-2.0', bytes: 639_000_000, fit: 'good' as const, have: 0, ready: false, ...patch });
const status = (patch: Partial<HubStatus> = {}): HubStatus => ({
  hardware: { ram_mb: 16200, vram_mb: 0, cores: 8 },
  recommended: 'kucuk',
  models: [model('kucuk'), model('yarim', { have: 5000 }), model('dev', { fit: 'too_big' })],
  engine_bytes: 26_000_000,
  fetching: null,
  running: null,
  ...patch,
});

beforeEach(() => {
  resetBridgeMock();
  b.onHub.mockResolvedValue(() => {});
  b.hubStatus.mockResolvedValue(status());
});

describe('model hub', () => {
  it('says what the computer can carry and counts the engine into the first download', async () => {
    render(<ModelHub onChange={() => {}} />);
    expect(await screen.findByText('Bu bilgisayar: 16 GB bellek, 8 çekirdek. Modeller işlemcide çalışır.')).toBeInTheDocument();
    expect(screen.getByText('Bu bilgisayar için önerilen.')).toBeInTheDocument();
    expect(screen.getByText('Bu bilgisayarın belleği yetmeyebilir.')).toBeInTheDocument();
    expect(screen.getAllByText('İndir (665 MB)')).toHaveLength(2);
    expect(screen.getByText('İndirmeyi sürdür')).toBeInTheDocument();
  });

  it('downloads, then runs the model and tells the panel', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    b.hubDownload.mockResolvedValue(status({ models: [model('kucuk', { ready: true, have: 639_000_000 })] }));
    b.hubStart.mockResolvedValue(status({ models: [model('kucuk', { ready: true })], running: 'kucuk' }));
    render(<ModelHub onChange={changed} />);
    await user.click((await screen.findAllByText('İndir (665 MB)'))[0]!);
    expect(b.hubDownload).toHaveBeenCalledWith('kucuk');
    await user.click(await screen.findByText('Çalıştır'));
    expect(await screen.findByText('ÇALIŞIYOR')).toBeInTheDocument();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('stays quiet when the user stops a download and explains a bad file', async () => {
    const user = userEvent.setup();
    b.hubDownload.mockRejectedValueOnce({ code: 'cancelled', message: 'stopped' }).mockRejectedValueOnce({ code: 'checksum', message: 'x' });
    render(<ModelHub onChange={() => {}} />);
    await user.click(await screen.findByText('İndirmeyi sürdür'));
    await waitFor(() => expect(b.hubStatus).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByText('İndirmeyi sürdür'));
    expect(await screen.findByRole('alert')).toHaveTextContent('beklenen dosya değil');
  });
});
