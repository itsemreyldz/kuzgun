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

/** Seconds of a video as "12:05", from an hour on "1:02:05". */
export function clockOf(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, String(seconds % 60).padStart(2, '0')];
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
