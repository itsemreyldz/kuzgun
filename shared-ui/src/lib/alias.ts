// Throw-away looking addresses. They are only text: KUZGUN has no mail server,
// so nothing sent to them can be read (the dialog says so).

// `.invalid` is reserved (RFC 2606): nobody can register it, so nobody can receive this mail.
export const ALIAS_DOMAIN = 'kuzgun.invalid';
// 32 symbols without look-alikes (no l, o, 0, 1), so a random byte maps evenly.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

export function randomAlias(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `kz-${Array.from(bytes, (b) => ALPHABET[b & 31]).join('')}@${ALIAS_DOMAIN}`;
}
