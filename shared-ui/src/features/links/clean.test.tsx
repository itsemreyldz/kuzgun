import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { resetUIForTests, useUI } from '../../store';
import { bridgeModule, resetBridgeMock } from '../../test/bridgeMock';
import { CleanDialog } from './CleanDialog';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;
const LINK = 'https://a.example/p?id=1&utm_source=x&fbclid=2';
beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  b.cleanLink!.mockImplementation(async (_: string, keep: string[] = []) => [`https://a.example/p?id=1${keep.map((k) => `&${k}`).join('')}`, 'cleaned', ['utm_source', 'fbclid'].filter((k) => !keep.includes(k))]);
  b.clipboardWrite!.mockResolvedValue(undefined);
});

it('shows what goes before anything is copied', async () => {
  await act(() => useUI.getState().copyClean(LINK));
  expect(b.clipboardWrite).not.toHaveBeenCalled();
  expect(useUI.getState().tool).toEqual({ kind: 'clean', url: LINK });
});

it('leaves in what the user wants to keep', async () => {
  render(<CleanDialog url={LINK} />);
  await userEvent.click(await screen.findByRole('checkbox', { name: 'utm_source' }));
  await waitFor(() => expect(screen.getByTestId('clean-address')).toHaveTextContent('https://a.example/p?id=1&utm_source'));
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  await userEvent.click(screen.getByRole('button', { name: 'Temiz bağlantıyı kopyala' }));
  expect(b.clipboardWrite).toHaveBeenCalledWith('https://a.example/p?id=1&utm_source');
});

it('claims nothing when the clipboard refuses', async () => {
  b.clipboardWrite!.mockRejectedValue({ code: 'internal', message: 'busy' });
  render(<CleanDialog url={LINK} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Olduğu gibi kopyala' }));
  expect(b.clipboardWrite).toHaveBeenCalledWith(LINK);
  expect(useUI.getState().toast ?? '').not.toContain('kopyalandı');
});
