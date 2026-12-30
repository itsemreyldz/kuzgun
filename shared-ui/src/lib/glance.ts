// Looking at the clipboard without being asked: when KUZGUN is returned to, several parts of the
// interface want to know what was copied, and the window says twice that it is back.

import { bridge } from './bridge';

let looking: Promise<string> | null = null;
let next: Promise<string> | null = null;

const look = () =>
  bridge
    .clipboardRead()
    .then((text) => text ?? '', () => '')
    .finally(() => {
      looking = null;
    });

/**
 * The text on the clipboard, or nothing. One look at a time: who asks while one is under way may have copied something
 * after it began, so all of them share the look that follows. The text itself is not kept.
 */
export function glance(): Promise<string> {
  if (!looking) return (looking = look());
  next ??= looking.then(() => {
    next = null;
    return (looking = look());
  });
  return next;
}
