import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import searchSource from '../../../../core-vault/src/page_scripts/search_cockpit.js?raw';
import { StartPage } from '../../components/StartPage';
import { makeTab, resetUIForTests, useUI } from '../../store';
import { makeVault, resetBridgeMock } from '../../test/bridgeMock';
import { Emblem, markFor, Wordmark } from './Brand';
import paths from './paths';

vi.mock('../../lib/bridge', async () => (await import('../../test/bridgeMock')).bridgeModule);

const sources = import.meta.glob('../../../../brand/telek-09/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const source = (name: string) => sources[`../../../../brand/telek-09/${name}.svg`]!;

beforeEach(() => {
  resetBridgeMock();
  resetUIForTests();
});

describe('brand', () => {
  it('is the approved drawing at every size', () => {
    for (const size of [16, 20, 24, 32]) expect(source(`Gece-${size}`)).toContain(`d="${markFor(size)}"`);
    for (const size of [40, 64, 300]) expect(source('Gece')).toContain(`d="${markFor(size)}"`);
    expect(markFor(13)).toBe(markFor(16));
    expect(markFor(18)).toBe(markFor(16));
    const { container } = render(<Emblem size={20} />);
    expect(container.querySelector('path')).toHaveAttribute('d', markFor(20));
  });

  it('writes the name in the approved letters, not in a font', () => {
    const { container } = render(<Wordmark />);
    expect(container.textContent).toBe('');
    expect(container.querySelectorAll('path')).toHaveLength(6);
    for (const [x, d] of paths.letters) expect(source('Gece-Yazi')).toContain(`<g transform="translate(${x} 0) scale(1)"><path fill-rule="evenodd" fill="#121625" d="${d}"/>`);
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
    for (const path of [markFor(24), ...paths.letters.map(([, d]) => d)]) expect(searchSource).toContain(`'${path}'`);
    expect(searchSource).not.toMatch(/el\('strong'/);
  });
});
