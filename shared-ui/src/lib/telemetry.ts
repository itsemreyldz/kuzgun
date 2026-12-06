/** Stable 5-digit node number derived from a seed (FNV-1a, not a secret). */
export function nodeId(seed: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return String(h % 100000).padStart(5, '0');
}

/** HH:MM:SS in local time. */
export function clock(ms: number): string {
  const d = new Date(ms);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Shorten a URL for list display without losing the host. */
export function shortUrl(url: string, max = 56): string {
  try {
    const u = new URL(url);
    const s = u.host + (u.pathname === '/' ? '' : u.pathname) + u.search;
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  } catch {
    return url.length > max ? url.slice(0, max - 1) + '…' : url;
  }
}
