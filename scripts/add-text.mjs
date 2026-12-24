// `node scripts/add-text.mjs <file.json>` — adds new interface texts to the five dictionaries.
// The file is { "Türkçe metin": ["en", "de", "ru", "es", "fr"], … }. Existing keys are updated;
// a value of null removes a text that is no longer used.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LANGS = ['en', 'de', 'ru', 'es', 'fr'];
const PER_FILE = 450;
// Tests bring a folder of their own: the real dictionaries are never a test's playground.
const root = process.argv[3] ?? fileURLToPath(new URL('../shared-ui/src/locales', import.meta.url));
const dir = (lang) => `${root}/${lang}/`;

const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const [key, values] of Object.entries(input)) {
  if (values !== null && (!Array.isArray(values) || values.length !== LANGS.length || values.some((v) => !v))) throw new Error(`five translations needed: ${key}`);
}
const removed = new Set(Object.keys(input).filter((k) => input[k] === null).map((k) => JSON.stringify(k)));

LANGS.forEach((lang, i) => {
  const folder = dir(lang);
  mkdirSync(folder, { recursive: true });
  const parts = readdirSync(folder).filter((f) => /^part\d+\.ts$/.test(f)).sort((a, b) => parseInt(a.slice(4)) - parseInt(b.slice(4)));
  const left = new Map(Object.entries(input).filter(([, values]) => values).map(([key, values]) => [JSON.stringify(key), JSON.stringify(values[i])]));
  // Keys that already exist are rewritten where they are.
  for (const part of parts) {
    const text = readFileSync(folder + part, 'utf8');
    const kept = text.split('\n').filter((l) => !removed.has(/^ {2}("(?:\\.|[^"\\])*"): /.exec(l)?.[1])).join('\n');
    const next = kept.replace(/^( {2})("(?:\\.|[^"\\])*"): (.*?),?(\r?)$/gm, (line, indent, key, _value, cr) => {
      if (!left.has(key)) return line;
      const value = left.get(key);
      left.delete(key);
      return `${indent}${key}: ${value},${cr}`;
    });
    if (next !== text) writeFileSync(folder + part, next);
  }
  while (left.size) {
    let last = parts[parts.length - 1];
    let lines = readFileSync(folder + last, 'utf8').split('\n');
    const eol = lines[0].endsWith('\r') ? '\r' : '';
    if (lines.length >= PER_FILE) {
      last = `part${parts.length + 1}.ts`;
      parts.push(last);
      lines = ["import type { Dictionary } from '../../lib/lang';", '', 'const part: Dictionary = {', '};', '', 'export default part;', ''].map((l) => l + eol);
      register(folder, `part${parts.length}`);
    }
    const close = lines.findIndex((l) => l.replace('\r', '') === '};');
    const before = lines[close - 1]?.replace(/\r$/, '') ?? '';
    if (before && !/[,{]$/.test(before)) lines[close - 1] = lines[close - 1].replace(/(\r?)$/, ',$1');
    const added = [...left].slice(0, Math.max(1, PER_FILE - lines.length));
    for (const [key] of added) left.delete(key);
    lines.splice(close, 0, ...added.map(([key, value]) => `  ${key}: ${value},${eol}`));
    writeFileSync(folder + last, lines.join('\n'));
  }
});
console.log(`${Object.keys(input).length} text(s) in ${LANGS.length} languages`);

function register(folder, name) {
  const file = folder + 'index.ts';
  if (!existsSync(file)) throw new Error(`no index in ${folder}`);
  let text = readFileSync(file, 'utf8');
  if (text.includes(`from './${name}';`)) return;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  text = text.replace(/(import part\d+ from '\.\/part\d+';)(?![\s\S]*import part\d+ from)/, `$1${eol}import ${name} from './${name}';`);
  text = text.replace(/(const dictionary: Dictionary = \{.*?)( \};)/, `$1, ...${name}$2`);
  writeFileSync(file, text);
}
