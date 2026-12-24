// What a work space may decide for itself (`Settings.workspaces`): its bookmarks bar,
// its colour, and whether its tabs keep their sign-ins apart from the other spaces.

import { isHexColor } from './color';
import type { DarkPreset, LightPreset, Settings, Theme, WorkspacePrefs } from './types';
import { plain } from './wallpapers';

/** Colours that read well as the accent on both the dark and the light look. */
export const ACCENT_CHOICES = ['#10B981', '#38BDF8', '#A78BFA', '#F59E0B', '#F472B6', '#FB7185'] as const;

const NONE: WorkspacePrefs = { bookmarks_bar: null, accent: null, isolated: false };

/** The container name a space's tabs open in, or '' when they share the everyday profile. */
export function isolationContainer(settings: Pick<Settings, 'workspaces'>, space: string): string {
  return space !== 'ghost' && settings.workspaces[space]?.isolated ? `ws-${space}` : '';
}

/** The theme with what a space wears of its own: its themes, its colour and its picture. */
export function lookFor(settings: Pick<Settings, 'workspaces'>, space: string, theme: Theme): Theme {
  const own = settings.workspaces[space];
  if (!own) return theme;
  const { accent, wallpaper } = own;
  return {
    ...theme,
    ...(accent && isHexColor(accent) ? { accent, accent_auto: false } : {}),
    ...(own.preset ? { preset: own.preset as DarkPreset } : {}),
    ...(own.light_preset ? { light_preset: own.light_preset as LightPreset } : {}),
    ...(wallpaper != null && wallpaper !== theme.wallpaper.id ? { wallpaper: plain(theme.wallpaper, wallpaper) } : {}),
  };
}

/** `settings` with `patch` applied to one space; a space that follows everything is not stored. */
export function withWorkspace(settings: Settings, space: string, patch: Partial<WorkspacePrefs>): Settings {
  const next: WorkspacePrefs = { ...NONE, ...settings.workspaces[space], ...patch };
  const { [space]: _old, ...others } = settings.workspaces;
  const plain = next.bookmarks_bar === null && next.accent === null && !next.isolated && !next.preset && !next.light_preset && next.wallpaper == null;
  return { ...settings, workspaces: plain ? others : { ...others, [space]: next } };
}
