import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import icon from '../../../../brand/icon.svg?raw';
import small from '../../../../brand/raven-small.svg?raw';
import raven from '../../../../brand/raven.svg?raw';
import searchSource from '../../../../core-vault/src/page_scripts/search_cockpit.js?raw';
import { StartPage } from '../../components/StartPage';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { Lockup, Wordmark } from './Brand';
import paths from './paths';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('brand', () => {
  it('draws every letter its words need', () => {
    for (const letter of 'KUZGUNARAMASEARCH') expect(paths.glyphs, letter).toHaveProperty(letter);
    const { container } = render(<Wordmark />);
    expect(container.querySelectorAll('path')).toHaveLength(6);
    expect(container.textContent).toBe('');
  });

  it('matches the editable sources', () => {
    for (const file of [raven, icon]) expect(file).toContain(`d="${paths.raven}"`);
    expect(small).toContain(`d="${paths.small}"`);
  });

  it('is announced by name, not read as shapes', () => {
    render(<Lockup search />);
    expect(screen.getByRole('img', { name: 'KUZGUN Arama' })).toBeInTheDocument();
  });

  it('heads the new tab, whose search says where it looks', () => {
    const tab = makeTab({ id: 't' });
    useUI.setState({ vault: makeVault(), tabs: [tab], activeTabId: 't', phase: 'unlocked' });
    const first = render(<StartPage tabId="t" />);
    expect(screen.getByRole('img', { name: 'KUZGUN Lykia' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'KUZGUN Arama' })).toBeInTheDocument();
    first.unmount();
    useUI.setState({ vault: makeVault({ settings: { ...makeVault().data.settings, search_cockpit: false } }) });
    render(<StartPage tabId="t" />);
    expect(screen.getByRole('img', { name: 'KUZGUN Lykia' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'DuckDuckGo ile ara' })).toBeInTheDocument();
  });

  it('is the same drawing on the search results page', () => {
    for (const path of [paths.small, paths.lens, ...[...'KUZGN'].map((l) => paths.glyphs[l as 'K'])]) {
      expect(searchSource).toContain(`'${path}'`);
    }
    expect(searchSource).not.toMatch(/el\('strong'/);
  });
});
