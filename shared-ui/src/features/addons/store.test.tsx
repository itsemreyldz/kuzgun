import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { bridge } from '../../lib/bridge';
import { applyVaultTheme } from '../../lib/theme';
import { resetUIForTests } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import Store from './Store';
import type { SdkMeta } from './sdkTypes';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const b = vi.mocked(bridge);
const vat: SdkMeta = {
  id: 'kdv',
  name: 'KDV',
  version: '1.0.0',
  author: 'KUZGUN',
  description: 'Vergi hesabı',
  kind: 'tool',
  reads: [],
  fields: [{ id: 'rate', label: 'Oran', kind: 'choice', options: ['20', '10'], value: '' }],
  colors: null,
};

describe('the store', () => {
  beforeEach(() => {
    resetBridgeMock();
    resetUIForTests();
  });

  it('asks nothing of the network until told, and shows what a package may do before adding it', async () => {
    b.sdkList.mockResolvedValue([]);
    b.sdkStore.mockResolvedValue([vat]);
    b.sdkStoreGet.mockResolvedValue('{"id":"kdv"}');
    b.sdkCheck.mockResolvedValue(vat);
    b.sdkInstall.mockResolvedValue(makeVault());
    render(<Store />);
    expect(b.sdkStore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Mağazayı getir' }));
    fireEvent.click(await screen.findByRole('button', { name: 'İncele: KDV' }));
    const consent = await screen.findByRole('region', { name: 'Yükleme onayı' });
    expect(consent.textContent).toContain('İnternete ve dosyalarınıza erişemez');
    expect(b.sdkInstall).not.toHaveBeenCalled();
    fireEvent.click(within(consent).getByRole('button', { name: 'Yükle' }));
    expect(b.sdkInstall).toHaveBeenCalledWith('{"id":"kdv"}');
  });

  it('runs an installed tool with what its boxes hold', async () => {
    b.sdkList.mockResolvedValue([vat]);
    b.sdkRun.mockResolvedValue('KDV: 200,00');
    render(<Store />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aç: KDV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Çalıştır' }));
    expect((await screen.findByTestId('tool-answer')).textContent).toBe('KDV: 200,00');
    expect(b.sdkRun).toHaveBeenCalledWith('kdv', { rate: '20' }, null);
  });

  it('paints with a theme package and takes the paint off again', () => {
    const root = document.createElement('div');
    const { theme } = makeVault().data;
    const colors = { accent: '#38BDF8', background: '#08101F', surface: '#0E1830', raised: '#162240' };
    applyVaultTheme({ theme, addons: { on: [], look: { id: 'g', colors } } }, root);
    expect(root.style.getPropertyValue('--kz-bg')).toBe('#08101F');
    expect(root.style.getPropertyValue('--kz-accent')).toBe('#38BDF8');
    applyVaultTheme({ theme, addons: { on: [] } }, root);
    expect(root.style.getPropertyValue('--kz-bg')).toBe('#09090B');
    expect(root.style.getPropertyValue('--kz-accent')).toBe(theme.accent);
  });
});
