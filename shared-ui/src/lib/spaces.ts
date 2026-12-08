// Work spaces: each holds its own tabs, and only the open one keeps pages in memory.

import { tx } from './lang';
import type { SessionTab, Tab } from './types';

export type SpaceId = 'daily' | 'work' | 'school' | 'research' | 'game' | 'ghost';

/** Named when asked, so the name follows the language. */
const named = (id: SpaceId, name: () => string) => ({
  id,
  get label() {
    return name();
  },
  get short() {
    return name();
  },
});

/** `daily` is the everyday space a tab is in unless the user says otherwise. */
export const SPACES = [
  named('daily', () => tx('Kişisel')),
  named('work', () => tx('İş')),
  named('school', () => tx('Okul')),
  named('research', () => tx('Araştırma')),
  named('game', () => tx('Oyun')),
];

/** A space of private tabs only; leaving it closes all of them. */
export const GHOST_SPACE = { id: 'ghost' as SpaceId, get label() {
    return tx('Gizli Hayalet Pencere');
  }, get short() {
    return tx('Hayalet');
  } };

export const spaceOf = (id: SpaceId) => (id === 'ghost' ? GHOST_SPACE : SPACES.find((s) => s.id === id)!);

/** The tabs of a space that is not on screen. */
export interface ParkedSpace {
  tabs: Tab[];
  active: string | null;
}

export type Parked = Partial<Record<SpaceId, ParkedSpace>>;

/** Which space a saved tab belongs to; anything unknown is everyday browsing. */
export const savedSpace = (t: SessionTab): SpaceId => SPACES.find((s) => s.id === t.space)?.id ?? 'daily';
