// What a work space may decide for itself (`Settings.workspaces`): its bookmarks bar,
// its colour, and whether its tabs keep their sign-ins apart from the other spaces.

import { isHexColor } from './color';
import type { Settings, WorkspacePrefs } from './types';

/** Colours that read well as the accent on both the dark and the light look. */
export const ACCENT_CHOICES = ['#10B981', '#38BDF8', '#A78BFA', '#F59E0B', '#F472B6', '#FB7185'] as const;

const NONE: WorkspacePrefs = { bookmarks_bar: null, accent: null, isolated: false };

/** The container name a space's tabs open in, or '' when they share the everyday profile. */
export function isolationContainer(settings: Pick<Settings, 'workspaces'>, space: string): string {
  return space !== 'ghost' && settings.workspaces[space]?.isolated ? `ws-${space}` : '';
}

/** The colour to paint a space with: its own when it has a valid one, otherwise `general`. */
export function accentFor(settings: Pick<Settings, 'workspaces'>, space: string, general: string): string {
  const own = settings.workspaces[space]?.accent;
  return own && isHexColor(own) ? own : general;
}

/** `settings` with `patch` applied to one space; a space that follows everything is not stored. */
export function withWorkspace(settings: Settings, space: string, patch: Partial<WorkspacePrefs>): Settings {
  const next: WorkspacePrefs = { ...NONE, ...settings.workspaces[space], ...patch };
  const { [space]: _old, ...others } = settings.workspaces;
  const plain = next.bookmarks_bar === null && next.accent === null && !next.isolated;
  return { ...settings, workspaces: plain ? others : { ...others, [space]: next } };
}
