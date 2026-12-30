// How the interface moves: seven profiles, one place. The numbers go to the CSS variables (`theme.ts`) and to the few
// movements that are made in scripts. The system's wish for less motion always wins (`calm`).

import { mark } from './lang';
import type { Motion, Moves, Theme } from './types';

/** What a new vault moves like (`Moves::default` in core-vault/src/migrator/moves.rs). */
export const NO_MOVES: Moves = { profile: 'system', speed: 100, distance: 100, spring: 0, light: 100, tabs: true, panels: true, trace: true, veil: 100 };

export type Profile = 'system' | 'calm' | 'balanced' | 'lively' | 'fast' | 'custom' | 'off';

/** The word an older KUZGUN knows, and what it has no word for. */
const STORED: Record<Profile, [Motion, Moves['profile']]> = {
  system: ['balanced', 'system'],
  calm: ['minimal', ''],
  balanced: ['balanced', ''],
  lively: ['expressive', ''],
  fast: ['balanced', 'fast'],
  custom: ['balanced', 'custom'],
  off: ['off', ''],
};

export const PROFILES: readonly (readonly [Profile, string])[] = [
  ['system', mark('Sistem')],
  ['calm', mark('Sakin')],
  ['balanced', mark('Dengeli')],
  ['lively', mark('Canlı')],
  ['fast', mark('Hızlı')],
  ['custom', mark('Özel')],
  ['off', mark('Kapalı')],
];

export function profileOf(theme: Pick<Theme, 'motion' | 'moves'>): Profile {
  // A word other than "balanced" was chosen last, perhaps in an older KUZGUN or on a phone.
  if (theme.motion === 'balanced' && theme.moves.profile) return theme.moves.profile;
  return (Object.keys(STORED) as Profile[]).find((p) => STORED[p][0] === theme.motion && !STORED[p][1])!;
}

export function withProfile(theme: Theme, profile: Profile): Theme {
  const [motion, own] = STORED[profile];
  return { ...theme, motion, moves: { ...theme.moves, profile: own } };
}

export interface Now {
  /** Times and distances are multiplied by these. */
  pace: number;
  far: number;
  /** 0 to 1: only what was dragged swings. */
  spring: number;
  light: number;
  veil: number;
  tabs: boolean;
  panels: boolean;
  trace: boolean;
}

const FEEL: Record<Profile, Pick<Now, 'pace' | 'far' | 'spring'>> = {
  system: { pace: 1, far: 1, spring: 0 },
  calm: { pace: 1, far: 0.5, spring: 0 },
  balanced: { pace: 1, far: 1, spring: 0 },
  lively: { pace: 1.2, far: 1.5, spring: 0.6 },
  fast: { pace: 0.72, far: 0.6, spring: 0 },
  custom: { pace: 1, far: 1, spring: 0 },
  off: { pace: 1, far: 0, spring: 0 },
};

export function motionOf(theme: Pick<Theme, 'motion' | 'moves'>): Now {
  const profile = profileOf(theme);
  const { speed, distance, spring, light, veil, tabs, panels, trace } = theme.moves;
  const own = profile === 'custom' ? { pace: 100 / speed, far: distance / 100, spring: spring / 100 } : {};
  return {
    ...FEEL[profile],
    ...own,
    light: profile === 'custom' ? light / 100 : 1,
    veil: veil / 100,
    tabs,
    panels,
    trace,
  };
}

/** What the look on screen says; written with every theme that is painted. */
export const motionNow: Now = motionOf({ motion: 'balanced', moves: NO_MOVES });

/** `--kz-spring`, for movements made in scripts. */
export const EASE = 'cubic-bezier(0.2, 0.75, 0.22, 1)';
/** The same with a little swing past the place: only for what the hand let go of. */
export const DROP_EASE = (spring: number) => `cubic-bezier(${0.2 + 0.1 * spring}, ${0.75 + 0.65 * spring}, ${0.22 + 0.28 * spring}, 1)`;
