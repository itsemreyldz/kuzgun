import { describe, expect, it } from 'vitest';
import { contrastRatio, PRESETS } from './color';
import { shortcutFor } from './shortcuts';
import { registrableDomain, siteOf } from './site';
import { fold, matches, suggest } from './suggest';
import { TAGS, tagOf } from './tags';
import type { Tab } from './types';

const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = { ctrlKey: true }) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

describe('shortcuts (same table as src-tauri/src/shortcuts.rs)', () => {
  it('maps every required combination', () => {
    const plain: Record<string, string> = {
      t: 'new_tab', w: 'close_tab', l: 'focus_address', r: 'reload', d: 'bookmark',
      b: 'bookmarks', h: 'history', j: 'downloads', k: 'palette', Tab: 'next_tab',
    };
    for (const [k, action] of Object.entries(plain)) expect(shortcutFor(key(k))).toBe(action);
    const shifted = { ctrlKey: true, shiftKey: true };
    expect(shortcutFor(key('N', shifted))).toBe('new_private_tab');
    expect(shortcutFor(key('Tab', shifted))).toBe('prev_tab');
    expect(shortcutFor(key('X', shifted))).toBe('ghost');
    expect(shortcutFor(key('F5', {}))).toBe('reload');
    expect(shortcutFor(key('t', { metaKey: true }))).toBe('new_tab');
  });

  it('leaves typing, AltGr and page shortcuts alone', () => {
    expect(shortcutFor(key('t', {}))).toBeNull();
    expect(shortcutFor(key('q', { ctrlKey: true, altKey: true }))).toBeNull();
    for (const k of 'cvxafpsz') expect(shortcutFor(key(k))).toBeNull();
  });
});

describe('site of a page (same rules as the shield)', () => {
  it('reduces hosts to their registrable domain', () => {
    expect(registrableDomain('news.bbc.co.uk')).toBe('bbc.co.uk');
    expect(registrableDomain('a.b.example.com.tr')).toBe('example.com.tr');
    expect(registrableDomain('192.168.1.10')).toBe('192.168.1.10');
    expect(siteOf('https://www.example.com:8443/x')).toBe('example.com');
    expect(siteOf('about:blank')).toBe('');
    expect(siteOf(null)).toBe('');
  });
});

describe('local suggestions', () => {
  it('folds Turkish letters', () => {
    expect(fold('İSTANBUL IŞIK Çağ')).toBe('istanbul isik cag');
    expect(matches('istanbul haber', 'İSTANBUL', 'Haberleri')).toBe(true);
    expect(matches('ankara', 'İstanbul')).toBe(false);
  });

  it('ranks host-prefix matches first and removes duplicate addresses', () => {
    const tabs = [{ id: 't1', url: 'https://open.example/', title: 'Exa açık' }] as Tab[];
    const out = suggest('exa', {
      tabs,
      bookmarks: [{ id: 'b', title: 'Yer imi', url: 'https://exa.example/', created_ms: 0, folder: '' }],
      history: [
        { url: 'https://exa.example/', title: 'Tekrar', last_visit_ms: 0, visits: 50 },
        { url: 'https://site.example/exa', title: 'Yol', last_visit_ms: 0, visits: 1 },
      ],
    });
    expect(out.map((s) => s.url)).toEqual(['https://exa.example/', 'https://open.example/', 'https://site.example/exa']);
    expect(out[0]!.kind).toBe('bookmark');
    expect(suggest('   ', { tabs, bookmarks: [], history: [] })).toEqual([]);
    expect(suggest('exa', { tabs, bookmarks: [], history: [], currentTabId: 't1' })).toEqual([]);
  });
});

describe('workspace labels', () => {
  it('uses ids the vault accepts and colours that read on the tab bar', () => {
    for (const t of TAGS) {
      expect(t.id).toMatch(/^[a-z-]{1,24}$/);
      expect(contrastRatio(t.color, '#09090B')).toBeGreaterThanOrEqual(3);
    }
    expect(tagOf('work')?.label).toBe('İş');
    expect(tagOf(null)).toBeUndefined();
    expect(PRESETS[0]!.accent).toBe('#10B981');
  });
});
