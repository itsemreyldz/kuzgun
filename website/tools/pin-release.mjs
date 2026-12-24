// Writes the published stable release into website/release.json, so that the site can name files, sizes and digests
// without asking GitHub from every visitor's browser:  node website/tools/pin-release.mjs v2.0.1
// Then: node website/tools/build.mjs. The status line of both README files is written with it. Only what GitHub has really published ends up on the site.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'https://api.github.com/repos/itsemreyldz/kuzgun/releases/tags/';
const KINDS = [
  ['setup', /_x64-setup\.exe$/],
  ['msi', /_x64_[a-z]{2}-[A-Z]{2}\.msi$/],
  ['portable', /^KUZGUN-portable-.*\.zip$/],
  ['sums', /^SHA256SUMS\.txt$/],
];

/** The lines of release.json, from GitHub's answer about one release. */
export function pinned(release) {
  if (release.draft || release.prerelease) throw new Error(`${release.tag_name} is not a stable release`);
  const files = KINDS.map(([kind, name]) => {
    const found = release.assets.filter((a) => name.test(a.name) && a.state === 'uploaded');
    if (found.length !== 1) throw new Error(`${found.length} files for ${kind} in ${release.tag_name}`);
    const [{ name: file, size, digest }] = found;
    if (!/^sha256:[0-9a-f]{64}$/.test(digest ?? '')) throw new Error(`no digest for ${file}`);
    return { kind, name: file, size, sha256: digest.slice(7) };
  });
  const version = release.tag_name.replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`not a stable version: ${version}`);
  return { version, date: release.published_at.slice(0, 10), lykia: Number(version.split('.')[0]) >= 3, files };
}

/** The line under the picture of README.md and README.tr.md. */
export function status(pin, lang) {
  const tr = lang === 'tr';
  if (pin.lykia) return tr ? `> **Durum.** Kararlı sürüm: **KUZGUN Lykia (${pin.version})**.` : `> **Status.** The stable version is **KUZGUN Lykia (${pin.version})**.`;
  return tr
    ? `> **Durum.** Kararlı sürüm: **${pin.version}**. Bu görüntülerdeki **KUZGUN Lykia (3.0)** hazırlanıyor ve henüz indirilemez.`
    : `> **Status.** The stable version is **${pin.version}**. **KUZGUN Lykia (3.0)**, shown in these pictures, is being prepared and cannot be downloaded yet.`;
}
export const withStatus = (text, pin, lang) => text.replace(/(<!-- status:start -->\n)[\s\S]*?(\n<!-- status:end -->)/, (_, a, b) => a + status(pin, lang) + b);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const answer = await fetch(API + encodeURIComponent(process.argv[2] ?? ''), { headers: { accept: 'application/vnd.github+json', 'user-agent': 'release-pin' } });
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
  const pin = pinned(await answer.json());
  const site = join(dirname(fileURLToPath(import.meta.url)), '..');
  writeFileSync(join(site, 'release.json'), `${JSON.stringify(pin, null, 2)}\n`);
  for (const [file, lang] of [['README.md', 'en'], ['README.tr.md', 'tr']]) {
    const path = join(site, '..', file);
    writeFileSync(path, withStatus(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), pin, lang));
  }
  console.log(`${pin.version}, ${pin.files.length} files`);
}
