import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { compare, context, digest, inventory, repo, seal, sha, validateManifest, verifyRelease } from '../release/chain.mjs';
import { checkAssets, publicationPolicy, publisher, title } from '../release/publish.mjs';

const env = tag => ({ GITHUB_REF_NAME: tag, GITHUB_REF: 'refs/tags/' + tag, GITHUB_SHA: 'a'.repeat(40),
  GITHUB_EVENT_NAME: 'push', GITHUB_REPOSITORY: repo });
const stable = context(env('v3.0.0')), beta = context(env('v3.0.0-beta.2'));
const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8').replaceAll('\r', '');

function checkWorkflow(source) {
  assert.match(source, /\non:\n  push:\n    tags: \['v\*'\]\npermissions:\n  contents: read\n/);
  assert.doesNotMatch(source, /pull_request|workflow_run|workflow_dispatch|write-all|secrets: inherit/);
  assert.match(source, /github\.event\.created && !github\.event\.deleted && !github\.event\.forced/);
  assert.match(source, /group: kuzgun-release\n/);
  const jobs = source.split('\njobs:\n')[1].split(/^  (\w+):\n/m);
  assert.equal(jobs.length, 23);
  const allowed = { binary_sign: 'windows-sign', installer_sign: 'windows-sign',
    manifest: 'manifest-sign', android_sign: 'android-sign' };
  for (let i = 1; i < jobs.length; i += 2) {
    const name = jobs[i], body = jobs[i + 1];
    const writer = ['publish', 'android_publish'].includes(name);
    assert.equal(body.includes('contents: write'), writer);
    assert.equal(body.includes('github.token'), writer);
    assert.equal(body.includes('secrets.'), !!allowed[name]);
    if (writer) assert.match(body, /environment: release-publish/);
    if (allowed[name]) assert.ok(body.includes('environment: ' + allowed[name]));
    if (writer || allowed[name]) assert.doesNotMatch(body, /cargo |gradle |npm run |tauri build|build-apk/);
    assert.match(body, /ref: \x24{{ github.sha }}\n          persist-credentials: false/);
    for (const line of body.split('\n').filter(l => l.includes('uses:'))) {
      assert.match(line, /^ +(?:- )?uses: actions\/(checkout|setup-node|setup-java|upload-artifact|download-artifact)@[a-f0-9]{40}$/);
    }
    if (body.includes('download-artifact')) {
      assert.match(body, /artifact-ids: .*\.outputs\.id/);
      assert.match(body, /EXPECTED: .*\.outputs\.digest/);
      assert.match(body, /chain\.mjs check /);
    }
    assert.doesNotMatch(body, /(?:run: .*|^          [^:\n]+ )\x24{{ github\.(?:event|ref)/m);
  }
}

test('workflow confines credentials, immutable action references and write permissions', () => {
  checkWorkflow(workflow);
  for (const [before, after] of [[/checkout@\w+/, 'checkout@v6'], ['contents: read', 'contents: write'],
    ['persist-credentials: false', 'persist-credentials: true'], ['artifact-ids:', 'name:'],
    ['push:', 'pull_request:'], ['ci --ignore-scripts', 'ci --ignore-scripts' + '\n          echo ' + '$' + '{{ github.ref }}']]) {
    assert.throws(() => checkWorkflow(workflow.replace(before, after)));
  }
});

test('untrusted events, foreign repositories, unsafe tags and incorrect refs fail', () => {
  for (const tag of ['v2', 'v1.2.3;id', 'v1.2.3/other', 'v1.2.3+build', 'v01.2.3', 'v1.2.3-beta.01', 'v1.2.3-gamma.1', 'v1.2.3-alpha', 'v1.2.3\n']) {
    assert.throws(() => context(env(tag)));
  }
  for (const change of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REPOSITORY: 'fork/kuzgun' },
    { GITHUB_REF: 'refs/heads/main' }, { GITHUB_SHA: 'main' }]) {
    assert.throws(() => context({ ...env(stable.tag), ...change }));
  }
});

test('channels advance by numeric version, preserve a newer beta and refuse re-publication', () => {
  const old = { tag_name: 'v2.9.9' }, newer = { tag_name: 'v3.0.0-beta.11', prerelease: true };
  assert.equal(publicationPolicy(stable, [old, newer]), true);
  assert.equal(publicationPolicy(stable, [old, { ...newer, tag_name: 'v3.1.0-beta.1' }]), false);
  assert.throws(() => publicationPolicy(beta, [newer]));
  assert.throws(() => publicationPolicy(stable, [{ tag_name: stable.tag, draft: true }]));
  assert.throws(() => publicationPolicy(stable, [{ tag_name: 'v3.1.0' }]));
  const order = ['v3.0.0-alpha.1', 'v3.0.0-alpha.2', 'v3.0.0-beta.1', 'v3.0.0-rc.1', 'v3.0.0', 'v3.0.1'];
  assert.deepEqual([...order].reverse().sort(compare), order);
  // A preview is published, but no channel is moved to it, and it stands in no other version's way.
  const preview = context(env('v3.1.0-alpha.1'));
  assert.equal(publicationPolicy(preview, [old, newer]), false);
  assert.equal(publicationPolicy(context(env('v3.0.1')), [{ tag_name: 'v3.1.0-alpha.1', prerelease: true }]), true);
  assert.equal(publicationPolicy(context(env('v3.0.0-rc.1')), [old, newer]), true);
  assert.deepEqual([title(stable), title(beta)], ['KUZGUN Lykia · 3.0.0', 'KUZGUN Lykia · ön sürüm 3.0.0-beta.2']);
});

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'kz-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('tag, main, checkout and both application versions must agree', t => {
  const dir = folder(t);
  const local = { ...env(stable.tag), PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' };
  const run = (exe, ...args) => execFileSync(exe, args, { cwd: dir, env: local, stdio: 'pipe', encoding: 'utf8' }).trim();
  const git = (...args) => run('git', '-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args);
  const guard = () => run(process.execPath, resolve('scripts/release/chain.mjs'), 'guard');
  git('init', '-q', '-b', 'main');
  mkdirSync(join(dir, 'desktop-client/src-tauri'), { recursive: true });
  writeFileSync(join(dir, 'desktop-client/src-tauri/tauri.conf.json'), JSON.stringify({ version: stable.v }));
  writeFileSync(join(dir, 'Cargo.toml'), '[workspace.package]\nversion = "3.0.0"\n');
  git('add', '.');
  git('commit', '-qm', 'fixture');
  git('tag', '-a', stable.tag, '-m', 'fixture');
  local.GITHUB_SHA = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  guard();
  writeFileSync(join(dir, 'Cargo.toml'), '[workspace.package]\nversion = "3.0.1"\n');
  assert.throws(guard);
  git('restore', 'Cargo.toml');
  git('commit', '--allow-empty', '-qm', 'later');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '--detach', local.GITHUB_SHA);
  assert.throws(guard);
});

function fixture(t, c) {
  const dir = folder(t);
  const base = 'https://github.com/' + repo + '/releases/download/' + c.tag + '/';
  const platforms = {};
  for (const file of c.packages) {
    const signature = Buffer.from('test signature ' + file).toString('base64');
    writeFileSync(join(dir, file), 'data');
    writeFileSync(join(dir, file + '.sig'), signature);
    platforms['windows-x86_64-' + (file.endsWith('.msi') ? 'msi' : 'nsis')] =
      { url: base + file, signature, size: 4, blake3: 'a'.repeat(64) };
  }
  platforms['windows-x86_64'] = platforms['windows-x86_64-nsis'];
  const m = { version: c.v, source_commit: c.commit, platforms, notes: 'Test release',
    filters: { version: c.v, serial: 42, blake3: 'b'.repeat(64), url: base + 'filters.txt' } };
  writeFileSync(join(dir, 'filters.txt'), readFileSync('core-vault/src/default_filters.txt'));
  writeFileSync(join(dir, c.zip), 'portable');
  writeFileSync(join(dir, 'latest.json'), JSON.stringify(m));
  return { dir, m, ...generateKeyPairSync('ed25519') };
}

for (const c of [stable, beta]) {
  test(c.tag + ' signed inventory binds every file and source commit', t => {
    const { dir, privateKey, publicKey } = fixture(t, c);
    const hash = digest(c, 'prepared', dir);
    assert.throws(() => digest({ ...c, commit: 'b'.repeat(40) }, 'prepared', dir, hash));
    seal(c, dir, privateKey, publicKey);
    verifyRelease(c, dir, publicKey);
    const signed = digest(c, 'release', dir);
    assert.throws(() => verifyRelease(c, dir, generateKeyPairSync('ed25519').publicKey));
    for (const name of c.stages.release) {
      const path = join(dir, name), original = readFileSync(path), changed = Buffer.from(original);
      changed[0] ^= 1;
      writeFileSync(path, changed);
      assert.throws(() => digest(c, 'release', dir, signed));
      assert.throws(() => verifyRelease(c, dir, publicKey), name);
      writeFileSync(path, original);
    }
    writeFileSync(join(dir, '.extra'), 'extra');
    assert.throws(() => digest(c, 'release', dir));
  });
}

test('manifest fields and platform selection must match the exact distribution', t => {
  const { dir, m } = fixture(t, beta);
  for (const change of [v => v.version = stable.v, v => v.source_commit = 'b'.repeat(40),
    v => v.platforms['windows-x86_64'].size++, v => v.platforms['windows-x86_64'].signature = 'other',
    v => v.platforms['windows-x86_64-nsis'].url = 'https://example.invalid/other.exe',
    v => v.platforms['windows-x86_64-msi'] = {}, v => v.filters.serial = 0]) {
    const next = structuredClone(m);
    change(next);
    writeFileSync(join(dir, 'latest.json'), JSON.stringify(next));
    assert.throws(() => validateManifest(beta, dir));
  }
});

test('permanent Android APKs only, no extra or temporary-key file', t => {
  const dir = folder(t);
  for (const name of stable.apk) writeFileSync(join(dir, name), name);
  writeFileSync(join(dir, 'SHA256SUMS-android.txt'), inventory(stable, dir, stable.apk));
  digest(stable, 'apk', dir);
  const files = assets(dir, stable.stages.apk);
  const release = { id: 123, draft: false, prerelease: false, assets: [] };
  const calls = [];
  const cli = (...args) => {
    if (args[0] === 'api') {
      return JSON.stringify(args.at(-1).includes('git/ref/') ?
        { object: { type: 'commit', sha: stable.commit } } : release);
    }
    assert.ok(!args.includes('--clobber'));
    calls.push(args[1]);
    if (args[1] === 'upload') release.assets = files;
  };
  const actions = publisher(cli, undefined, folder(t));
  assert.throws(() => actions.android(stable, dir, '999'));
  actions.android(stable, dir, '123');
  assert.throws(() => actions.android(stable, dir, '123'));
  assert.deepEqual(calls, ['upload', 'edit']);
  renameSync(join(dir, stable.apk[0]), join(dir, 'arm64_temporary-key.apk'));
  assert.throws(() => digest(stable, 'apk', dir));
});

function assets(dir, names) {
  return names.map(name => ({ name, state: 'uploaded', size: lstatSync(join(dir, name)).size,
    digest: 'sha256:' + sha(readFileSync(join(dir, name))) }));
}

test('only a verified draft goes public and the Beta alias receives the signed pair', t => {
  const { dir, privateKey, publicKey } = fixture(t, stable);
  seal(stable, dir, privateKey, publicKey);
  const pair = ['latest.json', 'latest.json.sig'];
  for (const fault of ['none', 'digest', 'tag', 'missing-signature']) {
    const history = [], draft = { tag_name: stable.tag, id: 7, draft: true, prerelease: false,
      assets: assets(dir, stable.stages.release) };
    const alias = { tag_name: 'beta', prerelease: true, assets: [] };
    const releases = [alias];
    const cli = (...args) => {
      const path = args.at(-1);
      if (args[0] === 'api') {
        if (path.includes('git/ref/')) return JSON.stringify({ object: { type: 'commit',
          sha: fault === 'tag' ? 'b'.repeat(40) : stable.commit } });
        if (path.includes('per_page')) return JSON.stringify([releases]);
        return JSON.stringify(path.endsWith('/beta') ? alias : draft);
      }
      history.push(args[1]);
      if (args[1] === 'create') {
        assert.ok(args.includes('--draft') && args.includes('--verify-tag'));
        if (fault === 'digest') draft.assets[0].digest = null;
        releases.push(draft);
      } else if (args[1] === 'edit') draft.draft = false;
      else if (args[1] === 'upload') {
        assert.deepEqual(args.slice(2), ['beta', ...pair.map(f => join(dir, f)), '--clobber']);
        alias.assets = assets(dir, fault === 'missing-signature' ? pair.slice(0, 1) : pair);
      }
    };
    const run = () => publisher(cli, publicKey, folder(t)).publish(stable, dir);
    if (fault === 'none') run();
    else assert.throws(run);
    if (fault === 'tag') assert.deepEqual(history, []);
    else if (fault === 'digest') assert.deepEqual(history, ['create']);
    else assert.deepEqual(history, ['create', 'edit', 'upload']);
  }
  assert.throws(() => checkAssets([], dir, pair));
});

test('an ordinary push is only verified: no secret, no write access, no release', () => {
  const source = readFileSync(new URL('../../.github/workflows/verify.yml', import.meta.url), 'utf8').replaceAll('\r', '');
  assert.match(source, /\npermissions:\n  contents: read\n/);
  assert.equal(source.match(/permissions:/g).length, 1);
  assert.doesNotMatch(source, /secrets\.|github\.token|GITHUB_TOKEN|: write|environment:|gh release|pull_request_target|workflow_run|upload-artifact|signer|tags:/);
  for (const line of source.split('\n').filter(l => l.includes('uses:'))) assert.match(line, /uses: actions\/(checkout|setup-node)@[a-f0-9]{40}$/);
  assert.equal(source.match(/persist-credentials: false/g).length, source.match(/actions\/checkout@/g).length);
  // Publishing starts from a version tag and from nothing else.
  assert.match(workflow, /\non:\n  push:\n    tags: \['v\*'\]\n/);
});
