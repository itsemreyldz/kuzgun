import { describe, expect, it } from 'vitest';
import { ACCENT_CHOICES, isolationContainer, lookFor, withWorkspace } from './workspaces';
import { DEFAULT_THEME } from './theme';
import type { Settings } from './types';

const prefs = (over = {}) => ({ bookmarks_bar: null, accent: null, isolated: false, ...over });
const settings = (workspaces: Settings['workspaces'] = {}) => ({ workspaces }) as Settings;

describe('a workspace that keeps its sign-ins apart', () => {
  it('gives its tabs a container of its own', () => {
    expect(isolationContainer(settings({ work: prefs({ isolated: true }) }), 'work')).toBe('ws-work');
    expect(isolationContainer(settings({ work: prefs({ isolated: true }) }), 'school')).toBe('');
    expect(isolationContainer(settings({ work: prefs() }), 'work')).toBe('');
    expect(isolationContainer(settings(), 'daily')).toBe('');
  });

  it('never applies to the ghost space, which already keeps nothing', () => {
    expect(isolationContainer(settings({ ghost: prefs({ isolated: true }) }), 'ghost')).toBe('');
  });
});

describe('the colour of a workspace', () => {
  it('is its own when it has one that is a real colour', () => {
    expect(lookFor(settings({ work: prefs({ accent: '#38BDF8' }) }), 'work', DEFAULT_THEME)).toMatchObject({ accent: '#38BDF8', accent_auto: false });
  });

  it('falls back to the general colour for none, an unknown space or something that is not a colour', () => {
    expect(lookFor(settings(), 'work', DEFAULT_THEME)).toEqual(DEFAULT_THEME);
    expect(lookFor(settings({ work: prefs({ accent: null }) }), 'work', DEFAULT_THEME)).toEqual(DEFAULT_THEME);
    expect(lookFor(settings({ work: prefs({ accent: 'red; background:url(x)' }) }), 'work', DEFAULT_THEME)).toEqual(DEFAULT_THEME);
  });

  it('offers a few colours that read well on both looks', () => {
    expect(ACCENT_CHOICES.length).toBeGreaterThanOrEqual(5);
    for (const c of ACCENT_CHOICES) expect(c).toMatch(/^#[0-9A-F]{6}$/);
  });
});

describe('changing one workspace', () => {
  it('leaves the others and the general choices alone', () => {
    const before = settings({ work: prefs({ accent: '#38BDF8' }) });
    const after = withWorkspace(before, 'school', { isolated: true });
    expect(after.workspaces.work).toEqual(prefs({ accent: '#38BDF8' }));
    expect(after.workspaces.school).toEqual(prefs({ isolated: true }));
  });

  it('starts from "follow the general choices" and drops a workspace that went back to that', () => {
    const one = withWorkspace(settings(), 'work', { accent: '#38BDF8' });
    expect(one.workspaces.work).toEqual(prefs({ accent: '#38BDF8' }));
    const back = withWorkspace(one, 'work', { accent: null });
    expect(back.workspaces).toEqual({});
  });
});

describe('the look of one workspace', () => {
  it('wears its own themes and picture; an empty picture is a choice too', () => {
    const general = { ...DEFAULT_THEME, wallpaper: { ...DEFAULT_THEME.wallpaper, id: 'own', hue: 30, dim: 40 } };
    const own = settings({ dev: prefs({ preset: 'midnight', light_preset: 'glacier', wallpaper: '' }) });
    expect(lookFor(own, 'dev', general)).toMatchObject({ preset: 'midnight', light_preset: 'glacier', wallpaper: { id: '', dim: 0 } });
    expect(lookFor(own, 'daily', general)).toBe(general);
    // The same picture keeps the light and crop the user gave it.
    expect(lookFor(settings({ dev: prefs({ wallpaper: 'own' }) }), 'dev', general).wallpaper.dim).toBe(40);
  });
});
