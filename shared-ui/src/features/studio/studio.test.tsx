import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PdfStudio from './PdfStudio';
import DataReader from './DataReader';
import ApiStation from './ApiStation';
import Recorder from './Recorder';
import Proof from './Proof';
import { startRecording, useRecording } from './capture';
import { drawn, pageList, paint } from './marks';
import { keepPdf } from './keptPdf';
import { keepDrawing, keptDrawing } from '../draw/kept';
import * as files from '../draw/files';
import { picturedDoc } from '../draw/model';
import { bridge } from '../../lib/bridge';
import { resetUIForTests, useUI } from '../../store';
import { resetBridgeMock } from '../../test/bridgeMock';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
// There is no canvas in the test DOM: the burning itself is checked with `paint`.
vi.mock('./marks', async (original) => ({ ...(await original<typeof import('./marks')>()), burn: vi.fn(async (png: string, marks: unknown[]) => `${png}+${marks.length}`) }));

const b = vi.mocked(bridge);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.studioPage.mockImplementation(async (_, page) => ({ png: `s${page}`, pages: 2, width: 595, height: 842 }));
  b.studioScan.mockImplementation(async (_, page) => (page === 1 ? [{ kind: 'iban', text: 'TR33 0006', x: 0.1, y: 0.2, w: 0.3, h: 0.05 }] : []));
  b.studioFlatten.mockResolvedValue('C:/x.pdf');
  b.studioAnnotate.mockResolvedValue('C:/x.pdf');
  b.studioSigned.mockResolvedValue(false);
  keepPdf(null);
  keepDrawing(null);
  b.textSave.mockResolvedValue(null);
});

const openFile = async () => {
  const user = userEvent.setup();
  render(<PdfStudio />);
  await user.upload(screen.getByLabelText('PDF seçin veya sürükleyin'), new File(['%PDF'], 'fatura.pdf', { type: 'application/pdf' }));
  await screen.findByAltText('1. sayfa');
  return user;
};
const stroke = (from: [number, number], to: [number, number]) => {
  const layer = screen.getByTestId('pdf-layer');
  layer.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  fireEvent.pointerDown(layer, { clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(layer, { clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(layer, { clientX: to[0], clientY: to[1] });
};

describe('PDF studio', () => {
  it('keeps the text of the file when there is nothing to hide', async () => {
    const user = await openFile();
    await user.click(screen.getByText('Vurgula'));
    stroke([10, 10], [60, 20]);
    await user.click(screen.getByText('Kopyayı kaydet'));
    await waitFor(() => expect(b.studioAnnotate).toHaveBeenCalled());
    expect(b.studioAnnotate.mock.calls[0]![1]).toEqual([{ page: 0, kind: 'highlight', x: 0.1, y: 0.1, w: 0.5, h: expect.closeTo(0.1) }]);
    expect(b.studioFlatten).not.toHaveBeenCalled();
  });

  it('rebuilds every page as a picture once anything is to be blacked out', async () => {
    const user = await openFile();
    await user.click(screen.getByText('Hassas bilgileri bul'));
    await screen.findByText(/kopyanın sayfaları resme çevrilir/);
    await user.click(screen.getByText('Kopyayı kaydet'));
    await waitFor(() => expect(b.studioFlatten).toHaveBeenCalled());
    expect(b.studioFlatten.mock.calls[0]![0]).toEqual([
      { jpeg: 's0+0', width: 595, height: 842 },
      { jpeg: 's1+1', width: 595, height: 842 },
    ]);
    expect(b.studioAnnotate).not.toHaveBeenCalled();
  });

  it('finds words on every page and marks them all at once', async () => {
    const user = await openFile();
    b.studioFind.mockImplementation(async (_, page) => (page === 1 ? [{ x: 0.2, y: 0.3, w: 0.1, h: 0.02 }] : []));
    await user.type(screen.getByRole('searchbox', { name: 'Belgede ara' }), 'ödeme{Enter}');
    await screen.findByText(/1 yerde bulundu/);
    // The page with the first hit is shown.
    expect(screen.getByAltText('2. sayfa')).toBeInTheDocument();
    await user.click(screen.getByText('Hepsini karart'));
    expect(within(screen.getByRole('list', { name: 'Bu sayfadaki işaretler' })).getByText('ödeme')).toBeInTheDocument();
  });

  it('writes a note, and copies only the chosen pages', async () => {
    const user = await openFile();
    await user.click(screen.getByRole('button', { name: 'Not' }));
    stroke([50, 50], [50, 50]);
    await user.type(screen.getByRole('textbox', { name: 'Not' }), 'Bakılacak');
    // An empty note is not written, and writing one is a single step.
    stroke([10, 10], [10, 10]);
    await user.click(screen.getByText('Geri al'));
    await user.type(screen.getByLabelText('Kopyaya girecek sayfalar'), '7');
    expect(screen.getByText('Kopyayı kaydet')).toBeDisabled();
    await user.clear(screen.getByLabelText('Kopyaya girecek sayfalar'));
    await user.type(screen.getByLabelText('Kopyaya girecek sayfalar'), '1');
    await user.click(screen.getByText('Kopyayı kaydet'));
    await waitFor(() => expect(b.studioAnnotate).toHaveBeenCalledWith(expect.anything(), [{ page: 0, kind: 'note', x: 0.5, y: 0.5, text: 'Bakılacak' }], 'fatura işaretli', '1'));
    expect([pageList('1-2, 5', 5), pageList('', 2), pageList('3-1', 5), pageList('0', 5), pageList('6', 5)]).toEqual([[0, 1, 4], [0, 1], null, null, null]);
  });

  it('warns that a signature will be void, and can be stopped between pages', async () => {
    b.studioSigned.mockResolvedValue(true);
    const user = await openFile();
    expect(screen.getByText(/imza geçersiz olur/)).toBeInTheDocument();
    let go = () => {};
    b.studioScan.mockImplementation(() => new Promise((done) => (go = () => done([{ kind: 'iban', text: 'TR', x: 0, y: 0, w: 1, h: 1 }]))));
    await user.click(screen.getByText('Hassas bilgileri bul'));
    await user.click(await screen.findByText('Durdur'));
    go();
    await waitFor(() => expect(useUI.getState().toast).toMatch(/^Durduruldu/));
    expect(b.studioScan).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('list', { name: 'Bu sayfadaki işaretler' })).toBeNull();
  });

  it('keeps unsaved marks while another part is open, and hands a page to the drawing part', async () => {
    vi.spyOn(files, 'docOfPng').mockResolvedValue(picturedDoc('data:image/png;base64,AAAA', 10, 10));
    const user = await openFile();
    stroke([10, 10], [60, 20]);
    cleanup();
    const toDrawing = vi.fn();
    render(<PdfStudio toDrawing={toDrawing} />);
    expect(screen.getByRole('list', { name: 'Bu sayfadaki işaretler' })).toBeInTheDocument();
    await user.click(screen.getByText('Sayfayı çiz'));
    await waitFor(() => expect(toDrawing).toHaveBeenCalled());
    expect(keptDrawing()!.name).toBe('fatura 1');
  });

  it('ignores a click without a drag, and paints redactions last', () => {
    expect(drawn('redact', 0, [0.5, 0.5], [[0.5, 0.5]])).toBeNull();
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (state, name: string) => (name in state ? state[name] : (...args: unknown[]) => void calls.push(`${name}${name === 'fillRect' ? `:${state.fillStyle}:${args}` : ''}`)),
      set: (state, name: string, value) => ((state[name] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    paint(ctx, 1000, 1000, [
      { page: 0, kind: 'redact', x: 0.1004, y: 0.1, w: 0.1, h: 0.1 },
      { page: 0, kind: 'highlight', x: 0, y: 0, w: 0.5, h: 0.5 },
    ]);
    const fills = calls.filter((c) => c.startsWith('fillRect'));
    expect(fills.at(-1)).toBe('fillRect:#000:99,99,103,102');
  });
});

describe('data reader', () => {
  it('opens a CSV, sorts it, draws a column and saves what is there', async () => {
    const user = userEvent.setup();
    render(<DataReader />);
    await user.upload(screen.getByLabelText('Veri dosyası'), new File(['ad,fiyat\nKahve,250\nÇay,90'], 'liste.csv'));
    await user.click(await screen.findByRole('button', { name: 'fiyat' }));
    expect(screen.getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual(['Çay90', 'Kahve250']);
    await user.selectOptions(screen.getByLabelText('Grafik sütunu'), '1');
    expect(screen.getByTestId('chart').textContent).toContain('Kahve250');
    await user.click(screen.getByText('CSV kaydet'));
    expect(b.textSave).toHaveBeenCalledWith('liste.csv', 'ad,fiyat\r\nKahve,250\r\nÇay,90');
  });
});

describe('API station', () => {
  it('sends the headers and body that were written', async () => {
    const user = userEvent.setup();
    b.studioRequest.mockResolvedValue({ status: 201, headers: [], body: '{"ok":true}', millis: 5, truncated: false });
    render(<ApiStation />);
    await user.selectOptions(screen.getByLabelText('Yöntem'), 'POST');
    await user.type(screen.getByLabelText('İstek adresi'), 'http://localhost:3000/a');
    await user.type(screen.getByLabelText('Başlıklar'), 'Authorization: Bearer a:b{enter}boş satır');
    await user.type(screen.getByLabelText('Gövde'), 'merhaba');
    await user.click(screen.getByText('Gönder'));
    expect(b.studioRequest).toHaveBeenCalledWith({ method: 'POST', url: 'http://localhost:3000/a', headers: [['Authorization', 'Bearer a:b']], body: 'merhaba' });
    expect((await screen.findByTestId('api-answer')).textContent).toContain('"ok": true');
  });
});

describe('screen recorder', () => {
  const stop = vi.fn();
  class FakeRecorder {
    static last: FakeRecorder;
    state = 'inactive';
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    constructor() {
      FakeRecorder.last = this;
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['kayit']) });
      this.onstop?.();
    }
  }

  beforeEach(() => {
    stop.mockClear();
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    const track = { stop, addEventListener: vi.fn() };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: vi.fn().mockResolvedValue({ getTracks: () => [track], getVideoTracks: () => [track] }) } });
    b.recordingSave.mockResolvedValue('C:/kayit.webm');
    useUI.setState({ phase: 'unlocked', ghost: false });
  });

  it('saves what was recorded when stopped, and lets the screen go', async () => {
    const user = userEvent.setup();
    render(<Recorder />);
    await user.click(screen.getByText('Kaydı başlat'));
    await user.click(await screen.findByText('Durdur ve kaydet'));
    await waitFor(() => expect(b.recordingSave).toHaveBeenCalledTimes(1));
    expect(new TextDecoder().decode(b.recordingSave.mock.calls[0]![0])).toBe('kayit');
    expect(stop).toHaveBeenCalled();
    expect(useRecording.getState().since).toBeNull();
  });

  it('does not start if the vault was locked while Windows was asking', async () => {
    const asked = startRecording(false);
    useUI.setState({ phase: 'locked' });
    await asked;
    expect(stop).toHaveBeenCalled();
    expect(useRecording.getState().since).toBeNull();
  });

  it('drops the recording when the vault is locked', async () => {
    await startRecording(false);
    useUI.setState({ phase: 'locked' });
    expect(stop).toHaveBeenCalled();
    expect(useRecording.getState().since).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(b.recordingSave).not.toHaveBeenCalled();
  });
});

describe('page proof', () => {
  const check = () => userEvent.upload(screen.getByLabelText('Kanıt dosyası'), new File(['zip'], 'kanit.zip'));

  it('says who signed an untouched proof', async () => {
    b.studioProofCheck.mockResolvedValue({ url: 'https://example.com/', title: 'Sipariş', taken_ms: 0, fingerprint: 'ab12 cd34', ours: false });
    render(<Proof />);
    await check();
    const result = await screen.findByTestId('proof-result');
    expect(result).toHaveTextContent('Geçerli');
    expect(result).toHaveTextContent('ab12 cd34');
  });

  it('calls a changed file invalid', async () => {
    b.studioProofCheck.mockRejectedValue({ code: 'proof_broken', message: '' });
    render(<Proof />);
    await check();
    expect(await screen.findByRole('alert')).toHaveTextContent('Geçersiz');
  });
});
