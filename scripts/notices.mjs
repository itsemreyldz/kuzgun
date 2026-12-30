// The licences of everything that goes out with the Windows app, in one file:
//   node scripts/notices.mjs      writes THIRD-PARTY-NOTICES.txt
// Reads the lock files and the packages that are already on this computer; asks the network for nothing.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOTICE = /^(licen[cs]e|copying|notice|unlicense)/i;
/** Also what lies deeper: a crate that carries somebody's C code keeps that licence beside the code. */
const NOT_OURS = /^(tests?|examples?|benches|fuzz|node_modules|wasi-libc)$/;
const textsOf = (dir) =>
  (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [])
    .flatMap((f) => {
      if (f.isDirectory()) return NOT_OURS.test(f.name) ? [] : textsOf(join(dir, f.name));
      return f.isFile() && NOTICE.test(f.name) && !/\.(rs|js|ts|c|h)$/.test(f.name) ? [readFileSync(join(dir, f.name), 'utf8').replace(/\r\n/g, '\n').trim()] : [];
    })
    .filter(Boolean);

/** Published without the text of their licence: it was taken from where the source is kept, and lies in scripts/notices. */
const KEPT = {
  'alloc-stdlib': ['alloc-stdlib'],
  selectors: ['selectors'],
  wasmi: ['wasmi'],
  wasmi_collections: ['wasmi'],
  wasmi_core: ['wasmi'],
  wasmi_ir: ['wasmi'],
  wasmparser: ['wasmparser'],
  'webview2-com': ['webview2-com'],
  'webview2-com-macros': ['webview2-com'],
  // Microsoft's own loader is linked into the program from here.
  'webview2-com-sys': ['webview2-com', 'webview2-sdk'],
};
const keptFor = (name) => (KEPT[name] ?? []).map((file) => readFileSync(join(root, 'scripts/notices', `${file}.txt`), 'utf8').replace(/\r\n/g, '\n').trim());

/** What the shell is made of: the normal dependencies on Windows, without what only builds or tests it. */
function crates() {
  const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--offline', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc', '--manifest-path', join(root, 'Cargo.toml')], { maxBuffer: 1 << 28 }));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const own = new Set(meta.workspace_members);
  const seen = new Set();
  const queue = [...own];
  while (queue.length) {
    for (const dep of nodes.get(queue.pop())?.deps ?? []) {
      if (seen.has(dep.pkg) || own.has(dep.pkg) || !dep.dep_kinds.some((k) => k.kind === null)) continue;
      seen.add(dep.pkg);
      queue.push(dep.pkg);
    }
  }
  return meta.packages.filter((p) => seen.has(p.id)).map((p) => ({ name: p.name, version: p.version, licence: p.license ?? '', from: p.repository ?? '', texts: textsOf(dirname(p.manifest_path)) }));
}

/** What the interface is made of. */
function modules() {
  const dir = join(root, 'shared-ui');
  const { packages } = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  const seen = new Set();
  const queue = Object.keys(packages[''].dependencies);
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    queue.push(...Object.keys(packages[`node_modules/${name}`]?.dependencies ?? {}));
  }
  return [...seen].map((name) => {
    const at = join(dir, 'node_modules', name);
    const own = JSON.parse(readFileSync(join(at, 'package.json'), 'utf8'));
    return { name, version: packages[`node_modules/${name}`].version, licence: own.license ?? '', from: (own.repository?.url ?? own.repository ?? '').replace(/^git\+/, ''), texts: textsOf(at) };
  });
}

const parts = [...crates(), ...modules()].map((p) => ({ ...p, texts: [...new Set([...p.texts, ...keptFor(p.name)])] })).sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'));
const texts = new Map();
for (const part of parts) for (const text of part.texts) texts.set(text, [...(texts.get(text) ?? []), `${part.name} ${part.version}`]);
const line = '='.repeat(78);
writeFileSync(
  join(root, 'THIRD-PARTY-NOTICES.txt'),
  [
    'KUZGUN is made with the software below. Each part keeps its own licence.',
    'KUZGUN itself: AGPL-3.0-only, see LICENSE. Microsoft Edge WebView2 Runtime is part of Windows and is not in this package.',
    '',
    ...parts.map((p) => `${p.name} ${p.version} | ${p.licence || 'NO LICENCE STATED'}${p.from ? ` | ${p.from}` : ''}`),
    ...[...texts].flatMap(([text, names]) => ['', line, names.join(', '), line, text]),
    '',
  ].join('\n'),
);
// The rest of rquickjs says nothing itself; its first crate carries the text for all three.
const silent = parts.filter((p) => !p.texts.length && !p.name.startsWith('rquickjs')).map((p) => `${p.name} ${p.version}`);
if (silent.length) throw new Error(`no licence text for: ${silent.join(', ')}`);
const unstated = parts.filter((p) => !p.licence).map((p) => `${p.name} ${p.version}`);
console.log(`${parts.length} parts, ${texts.size} texts${unstated.length ? `; no licence stated: ${unstated.join(', ')}` : ''}`);
