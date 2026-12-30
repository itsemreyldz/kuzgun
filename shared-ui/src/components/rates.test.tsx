import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { bridgeModule, resetBridgeMock } from '../test/bridgeMock';
import { makeVault } from '../test/vaultFixture';
import { resetUIForTests, useUI } from '../store';
import { makeTab } from '../store/model';
import { AddressBar } from './AddressBar';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);
const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a' })], activeTabId: 'a' });
});

it('gets no rates before the user allows it, then shows source and day', async () => {
  b.exchangeRates!.mockResolvedValue({ date: '28.12.2026', lira_per: { TRY: 1, EUR: 50 } });
  const saved = vi.fn(async (settings) => (useUI.setState((s) => ({ vault: { ...s.vault!, data: { ...s.vault!.data, settings } } })), true));
  useUI.setState({ saveSettings: saved as never });
  render(<AddressBar />);
  const field = screen.getByRole('combobox');
  await userEvent.click(field);
  await userEvent.clear(field);
  await userEvent.type(field, '100 EUR → TRY');
  const row = await screen.findByTestId('instant-answer');
  expect(row).toHaveTextContent('Günlük kuru göster');
  await new Promise((r) => setTimeout(r, 400));
  expect(b.exchangeRates).not.toHaveBeenCalled();
  fireEvent.mouseDown(row);
  expect(await screen.findByText('100 EUR = 5.000 TRY')).toBeInTheDocument();
  expect(screen.getByTestId('instant-answer')).toHaveTextContent('TCMB satış kuru, 28.12.2026');
  // Nothing that was typed goes along.
  expect(b.exchangeRates).toHaveBeenCalledWith();
});
