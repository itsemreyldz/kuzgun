// Nothing of a private tab is written down: not in the offline bag, not as a note, not on a board.

import { activeTab, useUI } from '../store';
import { mark, tx } from './lang';

export const NOT_KEPT = mark('Gizli sekmeden kalıcı kayıt yapılmaz.');

type State = ReturnType<typeof useUI.getState>;

/** Whether what `url`, or the page in front, shows is private. A guest's vault goes with the session, so it may keep. */
export function isPassing(s: State, url?: string): boolean {
  if (s.info?.guest) return false;
  if (activeTab(s)?.isPrivate) return true;
  const same = url ? s.tabs.filter((t) => t.url === url) : [];
  return same.length > 0 && same.every((t) => t.isPrivate);
}

/** Says why and answers true when the page in front must leave nothing behind. */
export function refusePassing(url?: string): boolean {
  const passing = isPassing(useUI.getState(), url);
  if (passing) useUI.getState().showToast(tx(NOT_KEPT));
  return passing;
}
