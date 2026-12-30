// Run before every commit: `node scripts/audit.mjs`. Looks only at files git would commit.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MAX_LINES = 600;

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
export const candidates = () =>
  [...new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0'))].filter((f) => f && existsSync(join(ROOT, f)));

const TEXT = /\.(rs|ts|tsx|js|mjs|cjs|json|toml|yml|yaml|md|html|css|kt|kts|swift|nsi|ps1|sh|txt|xml)$/i;
const SOURCE = /\.(rs|ts|tsx)$/;
const TEST = /(\.test\.|\.e2e\.|(^|\/)test\/|tests\.rs$|(^|\/)tests\/)/;

// Lines a tool signs its work with by itself. The names of people and the notices of licences are something else.
const TOOL = String.raw`\[?(claude|anthropic|copilot|chatgpt|openai|gemini|codex|cursor)\b`;
export const SIGNED = new RegExp(String.raw`co-authored-by:\s*${TOOL}|\bgenerated (with|by) ${TOOL}|noreply@anthropic\.com|yapay zek[âa] taraf[ıi]ndan (olu[şs]turul|[üu]retil)`, 'i');

// Each rule: [name, pattern, which files].
const RULES = [
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----|untrusted comment: (rsign|minisign) encrypted secret key/, () => true],
  ['local user path', /[A-Za-z]:[\\/]+Users[\\/]+(?!Public\b|runneradmin\b|<)[\w.-]+/, (f) => !TEST.test(f)],
  ['personal e-mail', /[\w.+-]+@(gmail|hotmail|outlook|yahoo|icloud)\.com/i, (f) => !TEST.test(f) && !f.startsWith('docs/superpowers/specs/') && f !== 'THIRD-PARTY-NOTICES.txt'], // Authors sign their licences.
  ['automatic signature of a tool', SIGNED, () => true],
  ['unfinished code', /\b(todo!|unimplemented!)\(|\bTODO\b|\bFIXME\b/, (f) => SOURCE.test(f)],
  ['raw invoke outside the bridge', /(?<![\w.])invoke(<[^>]*>)?\(\s*['"`]/, (f) => f.startsWith('shared-ui/src/') && !f.startsWith('shared-ui/src/lib/bridge') && !TEST.test(f)],
];
const FORBIDDEN_FILES = /(\.kuzgun-vault|\.keystore|\.jks|\.p12|\.pfx|\.mkv|\.webm|\.key)$|(^|\/)(vault\.[ab]\.bin|\.env(\..+)?)$/i;

export function audit(files = candidates()) {
  const found = [];
  for (const file of files) {
    if (FORBIDDEN_FILES.test(file)) found.push(`${file}: this kind of file is never committed`);
    if (!TEXT.test(file)) continue;
    const text = readFileSync(join(ROOT, file), 'utf8');
    const lines = text.split('\n');
    if (SOURCE.test(file) && lines.length - (text.endsWith('\n') ? 1 : 0) > MAX_LINES) {
      found.push(`${file}: ${lines.length} lines, the limit is ${MAX_LINES}`);
    }
    if (file === 'scripts/audit.mjs') continue;
    for (const [name, pattern, applies] of RULES) {
      if (!applies(file)) continue;
      const at = lines.findIndex((l) => pattern.test(l));
      if (at >= 0) found.push(`${file}:${at + 1}: ${name}`);
    }
  }
  return found;
}

/** The commits up to here whose message a tool has signed. */
export const signedCommits = (messages = git('log', '-z', '--format=%h %B')) =>
  messages.split('\0').filter((m) => SIGNED.test(m)).map((m) => `${m.split(' ')[0]}: automatic signature of a tool in the message`);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = [...audit(), ...signedCommits()];
  for (const f of found) console.error(f);
  console.log(found.length ? `${found.length} problem(s)` : 'audit clean');
  process.exit(found.length ? 1 : 0);
}
