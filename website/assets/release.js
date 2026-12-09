// The latest GitHub release, reduced to what the download section shows.
// No DOM here, so it is tested with `node --test`.

export const REPO = 'itsemreyldz/kuzgun';
export const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_URL = `https://github.com/${REPO}/releases`;

const KINDS = [
  { kind: 'setup', label: 'Kurulum programı (.exe)', match: /-setup\.exe$/i },
  { kind: 'msi', label: 'Windows Installer paketi (.msi)', match: /\.msi$/i },
  { kind: 'portable', label: 'Taşınabilir sürüm (.zip)', match: /portable.*\.zip$/i },
  // Android: one file per processor type. Files signed with a one-time key end in "_temporary-key.apk"
  // and are not listed.
  { kind: 'apk-arm64', label: 'Android, arm64 (çoğu telefon)', match: /_arm64\.apk$/i },
  { kind: 'apk-armv7', label: 'Android, armv7 (eski 32 bit telefonlar)', match: /_armv7\.apk$/i },
  { kind: 'apk-x86_64', label: 'Android, x86_64 (öykünücü, ChromeOS)', match: /_x86_64\.apk$/i },
];
const OWN_DOWNLOADS = `https://github.com/${REPO}/releases/download/`.toLowerCase();

/** `sha256sum` output lines, found anywhere in `text`: file name → lower-case digest. */
export function parseChecksums(text) {
  const found = new Map();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})[ \t]+\*?(\S+)\s*$/.exec(line);
    if (m) found.set(m[2], m[1].toLowerCase());
  }
  return found;
}

/** `null` when the release has nothing a visitor could download. */
export function describeRelease(json) {
  const assets = Array.isArray(json?.assets) ? json.assets : [];
  const fromNotes = parseChecksums(json?.body);
  const files = [];
  for (const { kind, label, match } of KINDS) {
    const a = assets.find((x) => match.test(x.name) && String(x.browser_download_url).toLowerCase().startsWith(OWN_DOWNLOADS));
    if (!a) continue;
    const digest = /^sha256:([0-9a-f]{64})$/i.exec(a.digest ?? '');
    files.push({
      kind,
      label,
      name: a.name,
      size: a.size,
      url: a.browser_download_url,
      sha256: digest ? digest[1].toLowerCase() : (fromNotes.get(a.name) ?? null),
    });
  }
  if (!files.length) return null;
  return { version: String(json.tag_name ?? ''), date: String(json.published_at ?? ''), files };
}

/** `{ state: 'ok', release }`, `{ state: 'none' }` (nothing published) or `{ state: 'error' }`. */
export async function loadRelease(fetchImpl = fetch) {
  try {
    const res = await fetchImpl(API_URL, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 404) return { state: 'none' };
    if (!res.ok) return { state: 'error' };
    const release = describeRelease(await res.json());
    return release ? { state: 'ok', release } : { state: 'none' };
  } catch {
    return { state: 'error' };
  }
}

export function formatSize(bytes) {
  const mb = bytes / 1024 / 1024;
  return mb >= 1
    ? `${mb.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
