// A guest session is a KUZGUN of its own (`guest.rs`): starting it leaves this window as it is.
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import type { UIState } from '../../store/types';

export async function startGuest(s: Pick<UIState, 'showToast'>): Promise<boolean> {
  try {
    await bridge.guestStart();
    return true;
  } catch (e) {
    s.showToast(tx('Misafir penceresi açılamadı: {0}', toCmdError(e).message));
    return false;
  }
}

/** Nothing of the session can be brought back, so it does not end with one stray press. */
export function endGuest(s: Pick<UIState, 'showToast' | 'lock'>): void {
  s.showToast(tx('Misafir oturumu bitsin mi? Açık sekmeler ve kaydetmediğiniz indirmeler silinir.'), { label: tx('Evet, bitir'), run: () => void s.lock() });
}
