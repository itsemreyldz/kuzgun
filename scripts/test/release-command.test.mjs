import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { msiVersion, nextVersion, notesProblems, release, rewrites } from '../release.mjs';

const real = fileURLToPath(new URL('../..', import.meta.url));
const NOTES = '# Türkçe\n## Güvenlik\n- Bir düzeltme\n\n# English\n## Security\n- A fix\n';

test('the next version follows from the kind of release', () => {
  const after = (from, ...kinds) => kinds.map((k) => nextVersion(from, k));
  assert.deepEqual(after('3.0.0', 'patch', 'minor', 'major', 'alpha', 'rc'), ['3.0.1', '3.1.0', '4.0.0', '3.1.0-alpha.1', '3.1.0-rc.1']);
  assert.deepEqual(after('3.1.0-beta.2', 'beta', 'rc', 'stable'), ['3.1.0-beta.3', '3.1.0-rc.1', '3.1.0']);
  for (const [from, kind] of [['3.0.0', 'stable'], ['3.1.0-beta.2', 'alpha'], ['3.1.0-beta.2', 'patch'], ['3', 'patch']]) assert.throws(() => nextVersion(from, kind));
  assert.deepEqual(['3.0.0', '3.0.0-alpha.4', '3.0.0-beta.2', '3.0.0-rc.1'].map(msiVersion), ['3.0.0', '3.0.0.4', '3.0.0.102', '3.0.0.201']);
  assert.throws(() => msiVersion('3.0.0-alpha.100'));
});

test('notes need a point in both languages and no blanks', () => {
  assert.deepEqual(notesProblems(NOTES), []);
  assert.equal(notesProblems('# Türkçe\n- bir\n').length, 1);
  assert.equal(notesProblems(NOTES.replace('A fix', '…')).length, 1);
  assert.equal(notesProblems(NOTES + 'x'.repeat(4000)).length, 1);
});

/** The files that carry a version, in a repository of their own with a place to send to. */
function copy(t) {
  const dir = mkdtempSync(join(tmpdir(), 'kz-version-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const root = join(dir, 'work');
  const current = JSON.parse(readFileSync(join(real, 'desktop-client/src-tauri/tauri.conf.json'), 'utf8')).version;
  // A number no package we use can have, so that what is left of it is really ours.
  const version = '97.0.0-alpha.1';
  for (const path of [...Object.keys(rewrites(current, version)), 'README.md']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(real, path), join(root, path));
  }
  for (const [path, write] of Object.entries(rewrites(current, version))) writeFileSync(join(root, path), write(readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n')));
  // The surrounding run may have been told which repository to use.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) delete process.env[name];
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  git('init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', 'test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git('config', k, v);
  git('init', '-q', '--bare', join(dir, 'origin.git'));
  git('remote', 'add', 'origin', join(dir, 'origin.git'));
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  return { root, git, version, say: () => {}, sent: () => execFileSync('git', ['for-each-ref', '--format=%(refname)'], { cwd: join(dir, 'origin.git'), encoding: 'utf8' }).trim() };
}

/** git grep ends with 1 when it finds nothing. */
function leftovers(git, version) {
  try {
    return git('grep', '-l', '-F', `"${version}"`, '--', '*.json', '*.toml', '*.lock');
  } catch (e) {
    if (e.status === 1) return '';
    throw e;
  }
}

test('a finished version can be followed by the next one', (t) => {
  const { root, git, say } = copy(t);
  for (const kind of ['stable', 'patch', 'beta']) {
    const { to } = release(root, kind, { say });
    mkdirSync(join(root, 'releases'), { recursive: true });
    writeFileSync(join(root, 'releases', `${to}.md`), NOTES);
    release(root, kind, { go: true, say });
  }
  assert.match(git('tag', '-l'), /v97\.0\.0\nv97\.0\.1\nv97\.1\.0-beta\.1/);
});

test('without --go nothing is touched', (t) => {
  const { root, git, version, say } = copy(t);
  const plan = release(root, 'beta', { say });
  assert.deepEqual([plan.to, plan.done], [nextVersion(version, 'beta'), false]);
  assert.match(plan.problems.join(), /not written yet/);
  assert.equal(git('status', '--porcelain'), '');
  assert.throws(() => release(root, 'beta', { push: true, say }), /needs --go/);
});

test('one command writes every place, commits and tags with the notes, and sends only when told', (t) => {
  const { root, git, version, say, sent } = copy(t);
  const to = nextVersion(version, 'beta');
  assert.throws(() => release(root, 'beta', { go: true, say }), /not ready/);
  assert.throws(() => release(root, 'beta', { go: true, say }), /not ready/, 'the empty template is no note');
  writeFileSync(join(root, 'releases', `${to}.md`), NOTES);

  // A check that fails leaves the files as they were.
  assert.throws(() => release(root, 'beta', { go: true, say, check: () => { throw new Error('red'); } }), /red/);
  assert.equal(git('status', '--porcelain', '--untracked-files=no'), '');

  assert.equal(release(root, 'beta', { go: true, say }).done, true);
  assert.equal(git('tag', '-l', '--format=%(contents)', `v${to}`).trim(), NOTES.trim());
  assert.equal(git('rev-parse', `v${to}^{commit}`), git('rev-parse', 'HEAD'));
  assert.equal(leftovers(git, version), '', 'the old number is gone');
  assert.equal(sent(), '');

  writeFileSync(join(root, 'releases', `${to.split('-')[0]}.md`), NOTES);
  release(root, 'stable', { go: true, push: true, say });
  assert.match(sent(), /refs\/heads\/main[\s\S]*refs\/tags\/v\d+\.\d+\.\d+$/);
  // The page of the project names a version only once GitHub has published it (website/tools/pin-release.mjs).
  assert.equal(git('diff', '--name-only', 'HEAD~2', '--', 'README.md'), '');
});
