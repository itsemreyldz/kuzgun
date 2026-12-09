import { describe, expect, it } from 'vitest';
import { copiedNote, copiedShort } from './clipboard';

describe('what is said after a copy', () => {
  it('names the time when the clipboard will be cleared', () => {
    expect(copiedNote('Parola', 30)).toBe('Parola kopyalandı. 30 sn sonra panodan silinir.');
    expect(copiedShort(300)).toBe('Kopyalandı; pano 300 saniye sonra silinir.');
  });

  it('is honest that nothing will clear it when the choice is "never"', () => {
    expect(copiedNote('Parola', 0)).toBe('Parola kopyalandı. Pano kendiliğinden silinmeyecek.');
    expect(copiedShort(0)).toBe('Kopyalandı; pano kendiliğinden silinmeyecek.');
  });
});
