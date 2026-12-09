import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Bridge from './Bridge';
import { resetMeshForTests, useMesh } from './state';
import { bridge } from '../../lib/bridge';
import { resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
// The camera itself is covered by ScanQr.test: here it just hands over what it read.
vi.mock('../../components/ScanQr', () => ({
  default: ({ onText }: { onText: (text: string) => void }) => (
    <>
      <button type="button" onClick={() => onText('kuzgun-mesh://192.168.1.9:4000#SCANNED')}>okunan: köprü</button>
      <button type="button" onClick={() => onText('kuzgun-sync://192.168.1.9:4000#SCANNED')}>okunan: eşitleme</button>
    </>
  ),
}));

const b = vi.mocked(bridge);
const connected = { state: 'connected' as const, clip: false, tasks: true, shared: [] as string[] };

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  resetMeshForTests();
});

describe('live bridge', () => {
  it('joins with a link alone, then asks the other device for a summary', async () => {
    const user = userEvent.setup();
    b.meshJoin.mockResolvedValue(connected);
    b.meshSummarize.mockRejectedValueOnce({ code: 'mesh_refused', message: 'x' }).mockResolvedValue('• kısa');
    render(<Bridge />);
    await user.type(screen.getByLabelText('Köprü bağlantısı veya adres'), 'kuzgun-mesh://127.0.0.1:5#ABC');
    expect(screen.queryByLabelText('Köprü kodu')).toBeNull();
    await user.click(screen.getByText('Köprüye bağlan'));
    expect(b.meshJoin).toHaveBeenCalledWith('kuzgun-mesh://127.0.0.1:5#ABC', '');
    await user.type(await screen.findByLabelText('Karşı cihazda özetlenecek metin'), 'uzun yazı');
    await user.click(screen.getByText('Karşı cihazda özetlet'));
    expect(await screen.findByRole('alert')).toHaveTextContent('kabul etmiyor');
    await user.click(screen.getByText('Karşı cihazda özetlet'));
    expect(await screen.findByTestId('mesh-answer')).toHaveTextContent('• kısa');
  });

  it('joins with the QR code read by the camera', async () => {
    const user = userEvent.setup();
    b.meshJoin.mockResolvedValue(connected);
    render(<Bridge />);
    await user.click(screen.getByRole('button', { name: 'Köprü QR kodunu okut' }));
    await user.click(await screen.findByRole('button', { name: 'okunan: köprü' }));
    expect(b.meshJoin).toHaveBeenCalledExactlyOnceWith('kuzgun-mesh://192.168.1.9:4000#SCANNED', '');
    expect(await screen.findByText('Diğer cihaz bağlı.')).toBeInTheDocument();
  });

  it('does not take a device-sync code for a bridge code', async () => {
    const user = userEvent.setup();
    render(<Bridge />);
    await user.click(screen.getByRole('button', { name: 'Köprü QR kodunu okut' }));
    await user.click(await screen.findByRole('button', { name: 'okunan: eşitleme' }));
    expect(b.meshJoin).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('köprü kodu değil');
  });

  it('keeps the clipboard switch off until asked', async () => {
    const user = userEvent.setup();
    b.meshStatus.mockResolvedValue(connected);
    b.meshOptions.mockResolvedValue({ ...connected, clip: true });
    render(<Bridge />);
    const clip = await screen.findByRole('switch', { name: 'Panoyu eşle' });
    expect(clip).toHaveAttribute('aria-checked', 'false');
    await user.click(clip);
    expect(b.meshOptions).toHaveBeenCalledWith(true, true);
    await waitFor(() => expect(clip).toHaveAttribute('aria-checked', 'true'));
  });

  it('withdraws an unused code when the panel closes, and forgets the session on lock', async () => {
    const user = userEvent.setup();
    useUI.setState({ phase: 'unlocked' });
    b.meshHost.mockResolvedValue({ address: '127.0.0.1:5', code: 'ABC', link: 'kuzgun-mesh://127.0.0.1:5#ABC', qr: { size: 1, rows: ['1'] } as never, expires_in: 300 });
    const panel = render(<Bridge />);
    await user.click(screen.getByText('Köprü kodu oluştur'));
    expect(await screen.findByTestId('mesh-link')).toHaveTextContent('kuzgun-mesh://');
    panel.unmount();
    expect(b.meshStop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(useMesh.getState().state).toBe('off'));
    useMesh.setState(connected);
    useUI.setState({ phase: 'locked' });
    expect(useMesh.getState().state).toBe('off');
  });
});
