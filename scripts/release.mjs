// Prepares a release of KUZGUN Lykia. Without --go it only says what would happen.
//   node scripts/release.mjs <patch|minor|major|alpha|beta|rc|stable>            the plan, nothing is changed
//   node scripts/release.mjs <…> --go           writes the version, checks, commits and tags on this computer
//   node scripts/release.mjs <…> --go --push    …and sends the commit and the tag, which starts the signed release
// The notes are `releases/<version>.md` with "# Türkçe" and "# English"; the program and the release page show them.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STAGES = ['alpha', 'beta', 'rc'];
const KINDS = ['patch', 'minor', 'major', ...STAGES, 'stable'];

export function nextVersion(current, kind) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta|rc)\.(\d+))?$/.exec(current);
  if (!m) throw new Error(`unknown version: ${current}`);
  const [major, minor, patch] = m.slice(1, 4).map(Number);
  const [stage, count] = [m[4], Number(m[5])];
  const plain = `${major}.${minor}.${patch}`;
  if (kind === 'stable') {
    if (!stage) throw new Error(`${current} is already stable: choose patch, minor or major`);
    return plain;
  }
  if (STAGES.includes(kind)) {
    if (!stage) return `${major}.${minor + 1}.0-${kind}.1`;
    if (STAGES.indexOf(kind) < STAGES.indexOf(stage)) throw new Error(`${current} is past ${kind}`);
    return `${plain}-${kind}.${kind === stage ? count + 1 : 1}`;
  }
  if (stage) throw new Error(`${current} is not finished: choose ${STAGES.slice(STAGES.indexOf(stage)).join(', ')} or stable`);
  return { patch: `${major}.${minor}.${patch + 1}`, minor: `${major}.${minor + 1}.0`, major: `${major + 1}.0.0` }[kind];
}

/** Windows Installer knows numbers only: the fourth tells the pre-releases of a version apart. */
export function msiVersion(v) {
  const [numbers, stage] = v.split('-');
  if (!stage) return numbers;
  const [name, count] = stage.split('.');
  if (Number(count) > 99) throw new Error('at most 99 pre-releases of a stage fit the installer’s number');
  return `${numbers}.${{ alpha: 0, beta: 100, rc: 200 }[name] + Number(count)}`;
}

/** Every file that names the version, and how it is written there. Each must change, or the release stops. */
export function rewrites(from, to) {
  const swap = (a, b, times) => (text) => {
    if (text.split(a).length - 1 !== times) throw new Error(`expected ${times} × ${a}`);
    return text.replaceAll(a, b);
  };
  const stage = (v) => `Sürüm ${v}${v.includes('-') ? ' · ön sürüm' : ''}`;
  const json = swap(`"version": "${from}"`, `"version": "${to}"`, 1);
  const lock = (text) => {
    const head = text.split('\n').slice(0, 12).join('\n');
    return swap(`"version": "${from}"`, `"version": "${to}"`, 2)(head) + text.slice(head.length);
  };
  const files = {
    'Cargo.toml': swap(`version = "${from}"`, `version = "${to}"`, 1),
    'Cargo.lock': (text) => {
      for (const name of ['core-vault', 'kuzgun-desktop']) text = swap(`name = "${name}"\nversion = "${from}"`, `name = "${name}"\nversion = "${to}"`, 1)(text);
      return text;
    },
    'desktop-client/src-tauri/Cargo.toml': swap(`core-vault = { version = "${from}"`, `core-vault = { version = "${to}"`, 1),
    'desktop-client/src-tauri/tauri.conf.json': (text) => {
      const wix = /("wix": \{\s*)("version": "[^"]*",\s*)?/;
      if (!wix.test(text)) throw new Error('no wix settings');
      // A finished version writes the same number in both places: the installer's is taken out before the program's is counted.
      return json(text.replace(wix, '$1')).replace(wix, (_, open) => `${open}"version": "${msiVersion(to)}",\n        `);
    },
    'desktop-client/src-tauri/installer/msi/tr-TR.wxl': swap(`${stage(from)}\n`, `${stage(to)}\n`, 1),
    'ios-client/project.yml': swap(`MARKETING_VERSION: "${from.split('-')[0]}"`, `MARKETING_VERSION: "${to.split('-')[0]}"`, 1),
  };
  for (const dir of ['desktop-client', 'shared-ui', 'e2e']) {
    files[`${dir}/package.json`] = json;
    files[`${dir}/package-lock.json`] = lock;
  }
  return files;
}

/** What is missing from the notes; empty when they are ready. */
export function notesProblems(text) {
  const parts = Object.fromEntries([...text.matchAll(/^# (Türkçe|English)\s*\n([\s\S]*?)(?=^# |$(?![\s\S]))/gm)].map((m) => [m[1], m[2]]));
  const out = ['Türkçe', 'English'].filter((l) => !/^- \S/m.test(parts[l] ?? '')).map((l) => `“# ${l}” has no point`);
  if (/<!--|\bTODO\b|…\s*$/m.test(text)) out.push('something is still to be written');
  if (text.length > 4000) out.push('longer than 4000 characters: the program would cut it');
  return out;
}

const TEMPLATE = '# Türkçe\n## Yenilikler\n- …\n\n# English\n## New\n- …\n';

export function release(root, kind, { go = false, push = false, say = console.log, check } = {}) {
  if (!KINDS.includes(kind)) throw new Error(`choose one of: ${KINDS.join(', ')}`);
  if (push && !go) throw new Error('--push needs --go');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const read = (path) => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');
  const from = JSON.parse(read('desktop-client/src-tauri/tauri.conf.json')).version;
  const to = nextVersion(from, kind);
  const tag = `v${to}`;
  const notes = `releases/${to}.md`;
  const changed = Object.entries(rewrites(from, to)).map(([path, write]) => {
    try {
      return [path, write(read(path))];
    } catch (e) {
      throw new Error(`${path}: ${e.message}`);
    }
  });
  const written = existsSync(join(root, notes));
  const problems = written ? notesProblems(read(notes)) : [`${notes} is not written yet`];
  // What is already staged would be committed under the release's name.
  const dirty = git('status', '--porcelain', '--untracked-files=no').split('\n').filter((l) => l && !l.endsWith(notes));
  if (dirty.length) problems.push(`${dirty.length} changed file(s) are not committed`);
  if (git('tag', '-l', tag)) problems.push(`${tag} exists already`);
  const branch = git('branch', '--show-current');
  if (push && branch !== 'main') problems.push(`a release is sent from main, this is ${branch}`);

  say(`${from} → ${to}  (${to.includes('-alpha.') ? 'preview: fetched by hand, offered to nobody' : to.includes('-') ? 'pre-release: Beta channel' : 'stable: everybody'})`);
  say(`  writes ${changed.length} files: ${changed.map(([path]) => path).join(', ')}`);
  say(`  commits, tags ${tag}${push ? ', sends both: GitHub then builds, signs and publishes' : ', sends nothing'}`);
  for (const p of problems) say(`  ! ${p}`);
  if (!go) {
    say('Nothing was changed. Add --go to do it.');
    return { to, problems, done: false };
  }
  if (problems.length) {
    if (!written) {
      mkdirSync(join(root, 'releases'), { recursive: true });
      writeFileSync(join(root, notes), TEMPLATE);
      say(`  made ${notes}: fill it in and run this again`);
    }
    throw new Error('not ready');
  }
  const before = changed.map(([path]) => [path, readFileSync(join(root, path))]);
  try {
    for (const [path, text] of changed) writeFileSync(join(root, path), text);
    check?.(to);
    git('add', '--', notes, ...changed.map(([path]) => path));
    git('commit', '-m', `KUZGUN Lykia ${to}`);
  } catch (e) {
    for (const [path, bytes] of before) writeFileSync(join(root, path), bytes);
    git('reset', '-q', '--', ...before.map(([path]) => path));
    throw e;
  }
  // Verbatim: git would drop the headings as comments.
  git('tag', '-a', tag, '--cleanup=verbatim', '-F', notes);
  if (push) git('push', '--atomic', 'origin', 'HEAD:main', `refs/tags/${tag}`);
  say(push ? `${tag} was sent.` : `${tag} is ready here. To publish: git push --atomic origin HEAD:main refs/tags/${tag}`);
  return { to, problems, done: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
  const unknown = flags.filter((f) => !['--go', '--push'].includes(f));
  try {
    if (unknown.length) throw new Error(`unknown: ${unknown.join(' ')}`);
    const check = () => {
      const run = (...args) => execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
      run('--test', 'scripts/test/version.test.mjs');
      run('scripts/audit.mjs');
    };
    release(root, process.argv[2], { go: flags.includes('--go'), push: flags.includes('--push'), check });
  } catch (e) {
    console.error(`Stopped: ${e.message}`);
    process.exit(1);
  }
}
