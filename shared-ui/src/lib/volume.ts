// The loudness of one tab as a percent of what its page asks for. Above 100 is the booster.

/** Three times the page's own loudness; the shell and the page script refuse anything higher. */
export const MAX_VOLUME = 300;
/** The slider moves in these steps, so 100 % and 300 % are both on it. */
export const BOOST_STEP = 10;

/** A whole percent from 0 to `MAX_VOLUME`; something that is not a number is the page's own 100. */
export function clampVolume(percent: number): number {
  if (!Number.isFinite(percent)) return 100;
  return Math.round(Math.min(MAX_VOLUME, Math.max(0, percent)));
}
