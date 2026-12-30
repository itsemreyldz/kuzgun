import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { resetUIForTests, useUI } from '../../store';
import { makeTab } from '../../store/model';
import { bridgeModule, resetBridgeMock } from '../../test/bridgeMock';
import { makeVault } from '../../test/vaultFixture';
import { elsewhere, TranslateDialog } from './TranslateDialog';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);
const b = bridgeModule.bridge as Record<string, ReturnType<typeof vi.fn>>;
const at = (ai_endpoint: string) => {
  const vault = makeVault();
  useUI.setState({ vault: { ...vault, data: { ...vault.data, local: { ...vault.data.local, ai_endpoint } } } });
};
beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
  useUI.setState({ phase: 'unlocked', vault: makeVault(), tabs: [makeTab({ id: 'a', url: 'https://a.example/' }), makeTab({ id: 'b', url: 'https://b.example/' })], activeTabId: 'a', tool: { kind: 'translate', tab: 'a', text: 'hello' } });
});

it('knows which model runs on another computer', () => {
  expect(['http://127.0.0.1:11434', 'http://localhost:1234', 'http://[::1]:80', 'http://192.168.1.9:11434', 'http://nas.local'].map(elsewhere)).toEqual([null, null, null, '192.168.1.9', 'nas.local']);
});

it('translates at once with the model of this computer', async () => {
  at('http://127.0.0.1:11434');
  b.aiChat!.mockResolvedValue('[[1]] merhaba');
  render(<TranslateDialog tab="a" text="hello" />);
  expect(await screen.findByText('merhaba')).toBeInTheDocument();
});

it('sends nothing to another computer before it is told to', async () => {
  at('http://192.168.1.9:11434');
  b.aiChat!.mockResolvedValue('merhaba');
  render(<TranslateDialog tab="a" text="hello" />);
  expect(screen.getByRole('dialog')).toHaveTextContent('Türkçe diline çevrilmek üzere ağınızdaki 192.168.1.9 bilgisayarına gönderilir');
  expect(b.aiChat).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Gönder ve çevir' }));
  expect(await screen.findByText('merhaba')).toBeInTheDocument();
});

it('shows a late answer nowhere once the tab has changed', async () => {
  at('http://127.0.0.1:11434');
  let answer!: (text: string) => void;
  b.aiChat!.mockReturnValue(new Promise((done) => (answer = done)));
  const view = render(<TranslateDialog tab="a" text="hello" />);
  act(() => useUI.getState().selectTab('b'));
  expect(useUI.getState().tool).toBeNull();
  view.unmount();
  await act(async () => answer('merhaba'));
  expect(screen.queryByText('merhaba')).toBeNull();
});
