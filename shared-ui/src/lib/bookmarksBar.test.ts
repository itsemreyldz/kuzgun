import { describe, expect, it } from 'vitest';
import { bookmarksBarOn, chipsOf } from './bookmarksBar';
import type { Bookmark, Settings } from './types';

const settings = (over: Partial<Settings> = {}) => ({ bookmarks_bar: false, workspaces: {}, ...over }) as Settings;
const bm = (id: string, folder = ''): Bookmark => ({ id, title: id.toUpperCase(), url: `https://${id}.example/`, folder, created_ms: 1 });

describe('whether the bar is shown', () => {
  it('follows the general switch', () => {
    expect(bookmarksBarOn(settings({ bookmarks_bar: true }), 'work')).toBe(true);
    expect(bookmarksBarOn(settings({ bookmarks_bar: false }), 'work')).toBe(false);
  });

  it('lets a workspace decide for itself, either way', () => {
    const s = settings({ bookmarks_bar: false, workspaces: { work: { bookmarks_bar: true, accent: null, isolated: false } } });
    expect(bookmarksBarOn(s, 'work')).toBe(true);
    expect(bookmarksBarOn(s, 'home')).toBe(false);
    const t = settings({ bookmarks_bar: true, workspaces: { home: { bookmarks_bar: false, accent: null, isolated: false } } });
    expect(bookmarksBarOn(t, 'home')).toBe(false);
    expect(bookmarksBarOn(t, 'work')).toBe(true);
  });

  it('falls back to the general switch for a workspace that says nothing', () => {
    const s = settings({ bookmarks_bar: true, workspaces: { work: { bookmarks_bar: null, accent: null, isolated: false } } });
    expect(bookmarksBarOn(s, 'work')).toBe(true);
  });
});

describe('what the bar holds', () => {
  it('shows the top level as chips and each folder as one entry, in the order they were saved', () => {
    const chips = chipsOf([bm('a'), bm('b', 'Haber'), bm('c'), bm('d', 'Haber'), bm('e', 'İş')]);
    expect(chips.map((c) => (c.kind === 'link' ? c.bookmark.id : `${c.name}:${c.items.length}`))).toEqual(['a', 'c', 'Haber:2', 'İş:1']);
  });

  it('is empty without bookmarks', () => {
    expect(chipsOf([])).toEqual([]);
  });
});
