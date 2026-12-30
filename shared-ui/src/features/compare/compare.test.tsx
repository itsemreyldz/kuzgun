import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompareBoard } from '../../components/CompareBoard';
import { areaOf, boardRows, corrected, currencyOf, unitPrices } from '../../lib/compare';
import type { Product } from '../../lib/types';
import { resetUIForTests, useUI } from '../../store';
import { makeTab } from '../../store/model';
import { bridgeModule, resetBridgeMock } from '../../test/bridgeMock';
import { makeVault } from '../../test/vaultFixture';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;
const flat = (price: string, features: [string, string][], currency = ''): Product => ({ title: 'Daire', price, currency, rating: '', features });

describe('the price of a square metre', () => {
  it('uses one kind of area for every column', () => {
    const a = flat('4.000.000 TL', [['m² (Brüt)', '120'], ['m² (Net)', '100']]);
    const c = flat('3.000.000 TL', [['m² (Brüt)', '100 m²'], ['m² (Net)', '80 m2']]);
    expect(unitPrices([a, c])).toEqual({ kind: 'net', values: [40000, 37500], currencies: ['TRY', 'TRY'] });
    // One of them gives the gross area only: the net of the other is not set against it.
    const gross = flat('3.000.000 TL', [['m² (Brüt)', '100']]);
    expect(unitPrices([a, gross])).toMatchObject({ kind: 'gross', values: [4000000 / 120, 30000] });
    expect(unitPrices([flat('1 TL', [['m² (Net)', '100']]), gross])).toBeNull();
    expect(unitPrices([a, flat('', [['m² (Net)', '90']])])).toBeNull();
  });

  it('takes no other number for an area, and knows the money of a price', () => {
    expect(areaOf(flat('', [['m² fiyatı', '40.000'], ['Bahçe m²', '500'], ['Metrekare', '95']]), 'plain')).toBe(95);
    expect([flat('₺10', []), flat('10 €', []), flat('10', [], 'usd'), flat('10', [])].map(currencyOf)).toEqual(['TRY', 'EUR', 'USD', '']);
  });

  it('leaves what is missing empty', () => {
    const rows = boardRows([flat('10 TL', [['Konum', 'Kaş']]), null]);
    expect(rows).toContainEqual(['Konum', 'Kaş', '']);
    expect(rows.map((r) => r[0]).join()).not.toContain('Metrekare');
    expect(corrected(null, { feature: 'Konum' }, 'Fethiye').features).toEqual([['Konum', 'Fethiye']]);
  });
});

describe('the board', () => {
  beforeEach(() => {
    resetBridgeMock();
    resetUIForTests();
    useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: ['a', 'b'].map((id) => makeTab({ id, url: `https://${id}.example/`, title: id })), activeTabId: 'a' });
  });

  it('can be put right by hand, and leads back to the page', async () => {
    b.comparePages!.mockResolvedValue([flat('4.000.000 TL', [['m² (Net)', '100']]), flat('3.000.000 TL', [])]);
    const user = userEvent.setup();
    render(<CompareBoard />);
    await user.click(screen.getByRole('button', { name: 'Karşılaştır' }));
    await screen.findByRole('row', { name: /^Fiyat/ });
    expect(screen.queryByRole('row', { name: /Metrekare/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Elle düzelt' }));
    await user.type(screen.getByRole('textbox', { name: 'm² (Net), 2' }), '60');
    await user.click(screen.getByRole('button', { name: 'Tabloya dön' }));
    expect(within(screen.getByRole('row', { name: /Metrekare fiyatı \(net\)/ })).getAllByRole('cell').map((c) => c.textContent)).toEqual(['40.000 TRY', '50.000 TRY']);
    await user.click(screen.getByRole('button', { name: 'b.example' }));
    expect(useUI.getState()).toMatchObject({ activeTabId: 'b', tool: null });
  });

  it('works without any page', async () => {
    useUI.setState({ tabs: [], activeTabId: null });
    const user = userEvent.setup();
    render(<CompareBoard />);
    await user.click(screen.getByRole('button', { name: 'Elle doldur' }));
    await user.type(screen.getByRole('textbox', { name: 'Fiyat, 1' }), '20');
    await user.type(screen.getByRole('textbox', { name: 'Fiyat, 2' }), '10');
    await user.click(screen.getByRole('button', { name: 'Tabloya dön' }));
    expect(screen.getByRole('cell', { name: /10.*En ucuz/ })).toBeInTheDocument();
    expect(b.comparePages).not.toHaveBeenCalled();
  });
});
