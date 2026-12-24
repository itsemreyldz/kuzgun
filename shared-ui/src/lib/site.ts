// Registrable domain (eTLD+1) of a page. Mirrors core-vault/src/shield.rs.

const MULTI_PART_SUFFIXES = new Set(
  'co.uk org.uk gov.uk ac.uk com.tr org.tr gov.tr edu.tr net.tr com.au net.au org.au com.br co.jp co.kr co.in co.nz com.cn com.mx com.ar co.za com.sg com.hk'.split(' '),
);

export function registrableDomain(host: string): string {
  const clean = host.replace(/\.+$/, '').toLowerCase();
  if (clean.includes(':') || /^[\d.]+$/.test(clean)) return clean;
  const labels = clean.split('.');
  const two = labels.slice(-2).join('.');
  return MULTI_PART_SUFFIXES.has(two) ? labels.slice(-3).join('.') : two;
}

/** Whether a per-site choice (host names, see core-vault privacy.rs) covers the page. */
export function coveredBy(keys: string[] | undefined, url: string | undefined): boolean {
  if (!keys?.length || !url || !siteOf(url)) return false;
  const host = new URL(url).hostname.replace(/\.+$/, '').replace(/^www\./, '');
  return keys.some((key) => host === key || host.endsWith(`.${key}`));
}

/** The site a web address belongs to, or '' for anything else. */
export function siteOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? registrableDomain(u.hostname) : '';
  } catch {
    return '';
  }
}

/** The key a page's own preferences are stored under (core-vault sites.rs host_key). */
export function hostKey(url: string): string {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' || protocol === 'https:' ? hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
}
