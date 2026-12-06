// Address-bar input → navigable URL (pure, unit-tested).

export const SEARCH_URL = 'https://duckduckgo.com/?q=';

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#].*)?$/i;
const LOCAL_RE = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?(?:[/?#].*)?$/i;

/**
 * Turn typed text into an https URL or a search query. Only http(s) ever
 * results; `javascript:`, `file:` and friends are treated as search text.
 */
export function normalizeInput(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return parseHttp(text);
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/\s]+:\d{1,5}(?:[/?#]|$)/.test(text)) {
    return SEARCH_URL + encodeURIComponent(text); // other scheme: never navigate
  }
  if (LOCAL_RE.test(text)) return parseHttp(`http://${text}`);
  if (!/\s/.test(text) && DOMAIN_RE.test(text)) return parseHttp(`https://${text}`);
  return SEARCH_URL + encodeURIComponent(text);
}

function parseHttp(candidate: string): string | null {
  try {
    const u = new URL(candidate);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u.toString() : null;
  } catch {
    return null;
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

export function titleFor(url: string): string {
  return hostOf(url).replace(/^www\./, '') || url;
}
