// Work spaces: each holds its own tabs, and only the open one keeps pages in memory.

import { tx } from './lang';
import type { SessionTab, Tab } from './types';

export type SpaceId = 'daily' | 'work' | 'research' | 'game' | 'ghost';

export const SPACES: { id: SpaceId; label: string; short: string }[] = [
  { id: 'daily', get label() {
    return tx('Günlük');
  }, get short() {
    return tx('Günlük');
  } },
  { id: 'work', get label() {
    return tx('İş / Geliştirme');
  }, get short() {
    return tx('İş');
  } },
  { id: 'research', get label() {
    return tx('Borsa / Araştırma');
  }, get short() {
    return tx('Araştırma');
  } },
  { id: 'game', get label() {
    return tx('Oyun');
  }, get short() {
    return tx('Oyun');
  } },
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
