// What the interface says after a secret was copied: when the clipboard is cleared, or that it is not.

import { tx } from './lang';

/** `seconds` is what the shell reports: 0 when the user chose that nothing clears the clipboard. */
export function copiedNote(what: string, seconds: number): string {
  return seconds > 0 ? tx('{0} kopyalandı. {1} sn sonra panodan silinir.', what, seconds) : tx('{0} kopyalandı. Pano kendiliğinden silinmeyecek.', what);
}

export function copiedShort(seconds: number): string {
  return seconds > 0 ? tx('Kopyalandı; pano {0} saniye sonra silinir.', seconds) : tx('Kopyalandı; pano kendiliğinden silinmeyecek.');
}
