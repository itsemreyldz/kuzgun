import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridge } from '../lib/bridge';
import { LANGUAGES, loadLanguage, tx, type Dictionary } from '../lib/lang';
import de from '../locales/de';
import en from '../locales/en';
import es from '../locales/es';
import fr from '../locales/fr';
import ru from '../locales/ru';
import { makeTab, resetUIForTests, useUI } from '../store';
import { makeVault, resetBridgeMock } from '../test/bridgeMock';
import SettingsPage from '../features/settings/SettingsPage';

vi.mock('../lib/bridge', async () => (await import('../test/bridgeMock')).bridgeModule);

const code = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}', '!../locales/**', '!../test/**', '!../lib/lang.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Every text handed to `tx()` or `mark()` anywhere in the interface. */
function sources(from: (file: string) => boolean = () => true): Set<string> {
  const out = new Set<string>();
  const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\r' };
  for (const [, text] of Object.entries(code).filter(([file]) => from(file)))
    for (const m of text.matchAll(/\b(?:tx|mark)\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g))
      out.add(m[2]!.replace(/\\(.)/g, (_, c: string) => escapes[c] ?? c));
  return out;
}

const dictionaries: Record<string, Dictionary> = { en, de, ru, es, fr };
const holes = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join();

describe('dictionaries', () => {
  it('has one for every language but the Turkish source', () => {
    expect(Object.keys(dictionaries).sort()).toEqual(LANGUAGES.map((l) => l.id).filter((id) => id !== 'tr').sort());
  });

  it.each(Object.entries(dictionaries))('%s translates every text, keeping its placeholders', (_, dictionary) => {
    const used = [...sources()];
    expect(used.length).toBeGreaterThan(1000);
    expect(used.filter((s) => !dictionary[s]?.trim())).toEqual([]);
    expect(used.filter((s) => holes(dictionary[s] ?? '') !== holes(s))).toEqual([]);
    // A text that left the code leaves the dictionaries too.
    expect(Object.keys(dictionary).filter((k) => !used.includes(k))).toEqual([]);
  });
});

describe('wording', () => {
  // Model prompts and the stories of the decoy screen are long on purpose.
  const shown = [...sources((file) => !/\/(ai\.ts|agent\.ts|GhostDecoy\.tsx)$/.test(file))];

  it('keeps every text short enough to read at a glance', () => {
    expect(shown.filter((s) => s.length > 120)).toEqual([]);
  });

  it('shows no raw technical labels in any language', () => {
    const raw = /\b[a-z]{3,}_[a-z]{3,}\b|\bundefined\b|\[object|\bNaN\b|SUNUCU YOK|NO SERVER/;
    expect([...sources(), ...Object.values(dictionaries).flatMap((d) => Object.values(d))].filter((s) => raw.test(s))).toEqual([]);
  });

  it.each(Object.entries(dictionaries))('%s keeps the spaces that join a text to its neighbour', (_, dictionary) => {
    const edges = (s: string) => `${/^\s/.test(s)}${/\s$/.test(s)}`;
    expect([...sources()].filter((s) => dictionary[s] && edges(dictionary[s]) !== edges(s))).toEqual([]);
  });
});

describe('switching', () => {
  beforeEach(() => {
    resetBridgeMock();
    resetUIForTests();
    useUI.setState({ vault: makeVault(), phase: 'unlocked', tabs: [makeTab({ id: 'a', url: '', title: 'Yeni Sekme' })], activeTabId: 'a' });
  });
  afterEach(async () => {
    await act(() => loadLanguage('tr'));
  });

  it('changes at once, renames empty tabs and is remembered', async () => {
    const view = render(<SettingsPage />);
    await userEvent.setup().selectOptions(screen.getByTestId('language'), 'de');
    await waitFor(() => expect(useUI.getState().lang).toBe('de'));
    expect(bridge.langSet).toHaveBeenCalledWith('de');
    expect(useUI.getState().tabs[0]!.title).toBe('Neuer Tab');
    expect(document.documentElement.lang).toBe('de');
    // The app remounts its screens on a change of language.
    view.unmount();
    render(<SettingsPage />);
    expect(screen.getByRole('button', { name: 'Tabs und Anordnung' })).toBeDefined();
    expect(screen.queryByText('Sekmeler ve düzen')).toBeNull();
    expect(screen.getByTestId('language')).toHaveFocus();
    expect(tx('{0} sekme', 3)).toBe(de['{0} sekme']!.replace('{0}', '3'));
  });
});
