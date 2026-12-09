// The camera view that reads a pairing code: what it asks of the camera and when it lets go.

import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScanQr from './ScanQr';

const read = vi.hoisted(() => vi.fn<(frame: unknown) => string | null>());
vi.mock('../lib/qrScan', () => ({ readQr: read }));

const stopped: boolean[] = [];
let ask: ReturnType<typeof vi.fn>;
let frames: Array<() => void>;

beforeEach(() => {
  stopped.length = 0;
  frames = [];
  read.mockReset().mockReturnValue(null);
  const track = { stop: () => stopped.push(true) };
  ask = vi.fn(async () => ({ getTracks: () => [track, track] }));
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: ask }, configurable: true });
  // jsdom has no video or canvas: the parts the view uses are stood in for.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { value: 1280, configurable: true });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { value: 720, configurable: true });
  Object.defineProperty(HTMLVideoElement.prototype, 'requestVideoFrameCallback', {
    value: (cb: () => void) => frames.push(cb),
    configurable: true,
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'cancelVideoFrameCallback', { value: () => undefined, configurable: true });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => undefined,
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ data: new Uint8ClampedArray(4), width, height }),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => vi.restoreAllMocks());

const frame = async () => act(async () => frames.shift()?.());

describe('ScanQr', () => {
  it('asks for the back camera, audio never', async () => {
    render(<ScanQr onText={() => undefined} onClose={() => undefined} />);
    await waitFor(() => expect(ask).toHaveBeenCalled());
    expect(ask.mock.calls[0]![0]).toMatchObject({ video: { facingMode: 'environment' }, audio: false });
  });

  it('hands over the text of the first symbol it sees and lets the camera go', async () => {
    const got = vi.fn();
    render(<ScanQr onText={got} onClose={() => undefined} />);
    await screen.findByText('Diğer cihazdaki QR kodunu kameraya tutun.');
    await frame(); // nothing in this frame
    expect(got).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1); // it keeps looking, one frame at a time
    read.mockReturnValue('kuzgun-sync://192.168.1.2:5000#ABCD');
    await frame();
    expect(got).toHaveBeenCalledExactlyOnceWith('kuzgun-sync://192.168.1.2:5000#ABCD');
    expect(stopped).toHaveLength(2);
    expect(frames).toHaveLength(0); // and stops looking
  });

  it('lets the camera go when closed', async () => {
    const closed = vi.fn();
    const view = render(<ScanQr onText={() => undefined} onClose={closed} />);
    await screen.findByText('Diğer cihazdaki QR kodunu kameraya tutun.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Kamerayı kapat' }));
    expect(closed).toHaveBeenCalled();
    view.unmount();
    expect(stopped).toHaveLength(2);
  });

  it('does not keep a camera that arrived after it was closed', async () => {
    let arrive: (s: unknown) => void = () => undefined;
    ask.mockReturnValue(new Promise((done) => (arrive = done)));
    const view = render(<ScanQr onText={() => undefined} onClose={() => undefined} />);
    view.unmount();
    await act(async () => arrive({ getTracks: () => [{ stop: () => stopped.push(true) }] }));
    expect(stopped).toHaveLength(1);
    expect(frames).toHaveLength(0);
  });

  it.each([
    ['NotAllowedError', 'Kamera izni verilmedi'],
    ['NotFoundError', 'Kamera bulunamadı.'],
    ['AbortError', 'Kamera açılamadı.'],
  ])('says why there is no picture (%s)', async (name, text) => {
    ask.mockRejectedValue(new DOMException('x', name));
    render(<ScanQr onText={() => undefined} onClose={() => undefined} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(frames).toHaveLength(0);
  });
});
