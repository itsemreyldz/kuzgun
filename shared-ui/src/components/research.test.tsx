import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { boardRows, cheapest, priceValue } from '../lib/compare';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import type { Product } from '../lib/types';
import { CompareBoard } from './CompareBoard';
import { PhoneBridge } from './PhoneBridge';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
const b = vi.mocked(bridge);
const product = (over: Partial<Product>): Product => ({ title: 'Ürün', price: '', currency: '', rating: '', features: [], ...over });
const offer = { url: 'http://192.168.1.5:5000/abc', name: 'a.txt', size: 7, qr: { size: 1, rows: ['1'] }, expires_in: 300 };

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  const tabs = ['a', 'b'].map((id) => makeTab({ id, url: `https://${id}.example/`, title: `Sayfa ${id}` }));
  useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs, activeTabId: 'a' });
});

describe('comparison board', () => {
  it('reads prices however they are written', () => {
    expect(['1.299,90 TL', '$1,299.90', '199.9', '12.500', '1.250.000', 'yok'].map(priceValue)).toEqual([1299.9, 1299.9, 199.9, 12500, 1250000, null]);
    expect(cheapest([product({ price: '20' }), null, product({ price: '10' })])).toBe(2);
    expect(cheapest([product({ price: '20', currency: 'TRY' }), product({ price: '10', currency: 'USD' })])).toBeNull();
  });

  it('lines up the same feature of different pages', () => {
    const rows = boardRows([product({ features: [['Renk', 'Siyah']] }), product({ features: [['renk', 'Beyaz'], ['Ağırlık', '2 kg']] })]);
    expect(rows.slice(1)).toEqual([['Renk', 'Siyah', 'Beyaz'], ['Ağırlık', '', '2 kg']]);
  });

  it('compares the ticked tabs and marks the cheapest', async () => {
    b.comparePages.mockResolvedValue([product({ title: 'Pahalı', price: '300' }), product({ title: 'Ucuz', price: '200' })]);
    render(<CompareBoard />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Karşılaştır' }));
    expect(b.comparePages).toHaveBeenCalledWith(['a', 'b']);
    expect(await screen.findByRole('cell', { name: /200.*En ucuz/ })).toBeInTheDocument();

    b.boardsList.mockResolvedValue([]);
    b.boardSave.mockResolvedValue(undefined);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tuvale ekle' }));
    const [card] = b.boardSave.mock.calls[0]![0].cards;
    expect(card).toMatchObject({ kind: 'table', title: 'Karşılaştırma' });
    expect(card!.rows).toContainEqual(['Ürün', 'Pahalı', 'Ucuz']);
  });
});

describe('phone bridge', () => {
  it('shows a code for dropped files and closes the door with the window', async () => {
    b.phoneDrop.mockResolvedValue(offer);
    const view = render(<PhoneBridge />);
    const file = new File(['merhaba'], 'a.txt');
    file.arrayBuffer = async () => new TextEncoder().encode('merhaba').buffer;
    fireEvent.drop(screen.getByTestId('phone-drop'), { dataTransfer: { files: [file], getData: () => '' } });
    expect(await screen.findByRole('img', { name: 'Telefonla okutulacak QR kod' })).toBeInTheDocument();
    await waitFor(() => expect(b.phoneDrop).toHaveBeenCalledWith('a.txt', expect.anything()));
    view.unmount();
    expect(b.phoneStop).toHaveBeenCalled();
  });

  it('hides transfer controls on open Wi-Fi', () => {
    useUI.setState({ openWifi: true });
    render(<PhoneBridge />);
    expect(screen.getByRole('status')).toHaveTextContent('Açık Wi-Fi');
    expect(screen.queryByTestId('phone-drop')).toBeNull();
    expect(b.phonePick).not.toHaveBeenCalled();
  });

  it('sends typed text', async () => {
    b.phoneText.mockResolvedValue(offer);
    render(<PhoneBridge />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Telefona gönderilecek metin'), 'selam');
    await user.click(screen.getByRole('button', { name: 'Metni gönder' }));
    expect(b.phoneText).toHaveBeenCalledWith('selam');
  });
});
