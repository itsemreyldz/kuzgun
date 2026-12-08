import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PdfStudio from './PdfStudio';
import DataReader from './DataReader';
import ApiStation from './ApiStation';
import { drawn, paint } from './marks';
import { bridge } from '../../lib/bridge';
import { resetUIForTests } from '../../store';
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
