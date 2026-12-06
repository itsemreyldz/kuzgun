// Master-password strength estimate (pure, unit-tested).
// The vault has no recovery path, so we are strict about length and
// predictability but never send the password anywhere.

export const MIN_PASSWORD_LENGTH = 10;

export interface Strength {
  /** 0 (unusable) … 4 (excellent) */
  score: 0 | 1 | 2 | 3 | 4;
  bits: number;
  ok: boolean;
  hint: 'too_short' | 'common' | 'repetitive' | 'weak' | 'fair' | 'good' | 'excellent';
}

const COMMON = [
  'password', 'parola', 'sifre', 'şifre', '123456', 'qwerty', 'letmein', 'admin', 'kuzgun',
  'iloveyou', 'welcome', 'istanbul', 'ankara', 'galatasaray', 'fenerbahce', 'besiktas', 'trabzonspor',
];

function poolSize(pw: string): number {
  let pool = 0;
  if (/[a-zçğıöşü]/.test(pw)) pool += 29;
  if (/[A-ZÇĞİÖŞÜ]/.test(pw)) pool += 29;
  if (/\d/.test(pw)) pool += 10;
  if (/[^A-Za-z0-9çğıöşüÇĞİÖŞÜ]/.test(pw)) pool += 33;
  return pool;
}

export function passwordStrength(pw: string): Strength {
  if ([...pw].length < MIN_PASSWORD_LENGTH) return { score: 0, bits: 0, ok: false, hint: 'too_short' };
  const lower = pw.toLowerCase();
  const unique = new Set(pw).size;
  if (unique <= 3 || /^(.{1,3})\1+$/.test(pw)) return { score: 0, bits: 0, ok: false, hint: 'repetitive' };
  // subtract the common-word share instead of rejecting passphrases that merely contain one
  let effective = [...pw].length;
  for (const w of COMMON) if (lower.includes(w)) effective -= w.length;
  if (effective < 6) return { score: 0, bits: 0, ok: false, hint: 'common' };

  const bits = Math.round(effective * Math.log2(Math.max(poolSize(pw), 2)) * 0.8);
  if (bits < 45) return { score: 1, bits, ok: false, hint: 'weak' };
  if (bits < 60) return { score: 2, bits, ok: true, hint: 'fair' };
  if (bits < 80) return { score: 3, bits, ok: true, hint: 'good' };
  return { score: 4, bits, ok: true, hint: 'excellent' };
}
