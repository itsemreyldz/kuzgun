import assert from 'node:assert/strict';
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const repo = 'itsemreyldz/kuzgun';
const config = 'desktop-client/src-tauri/tauri.conf.json';
const read = path => readFileSync(path, 'utf8');
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const tagPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/;
const stageRank = ['alpha', 'beta', 'rc', undefined];

export function compare(a, b) {
  const parse = tag => {
    assert.match(tag, tagPattern);
    const [major, minor, patch, stage, count] = tagPattern.exec(tag).slice(1);
    return [major, minor, patch, stageRank.indexOf(stage), count ?? 0].map(BigInt);
  };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

export function context(env = process.env) {
  const { GITHUB_REF_NAME: tag, GITHUB_SHA: commit } = env;
  assert.equal(env.GITHUB_REPOSITORY, repo);
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_REF, 'refs/tags/' + tag);
  assert.match(tag, tagPattern);
  assert.match(commit, /^[a-f0-9]{40}$/);
  const v = tag.slice(1), beta = v.includes('-');
  const exe = 'KUZGUN_' + v + '_x64-setup.exe';
  const msi = 'KUZGUN_' + v + '_x64_tr-TR.msi';
  const zip = 'KUZGUN-portable-' + v + '.zip';
  const packages = beta ? [exe] : [exe, msi];
  const installers = [...packages.flatMap(f => [f, f + '.sig']), zip];
  const prepared = [...installers, 'filters.txt', 'latest.json'];
  const apk = ['arm64', 'armv7', 'x86_64'].map(abi => 'KUZGUN_' + v + '_' + abi + '.apk');
  const stages = {
    binary: ['kuzgun-desktop.exe'], unsigned: [...packages, zip], installers, prepared,
    release: [...prepared, 'latest.json.sig', 'SHA256SUMS.txt', 'SHA256SUMS.txt.sig'],
    android: ['arm64-v8a', 'armeabi-v7a', 'x86_64'].map(abi => 'app-' + abi + '-release-unsigned.apk'),
    apk: [...apk, 'SHA256SUMS-android.txt'],
  };
  // A preview is fetched by hand: no installed copy is ever offered one.
  return { tag, commit, v, beta, preview: v.includes('-alpha.'), packages, zip, apk, stages };
}

export function guard(c) {
  assert.equal(git('rev-parse', 'HEAD'), c.commit);
  assert.equal(git('rev-parse', 'refs/tags/' + c.tag + '^{commit}'), c.commit);
  assert.equal(git('rev-parse', 'refs/remotes/origin/main'), c.commit);
  assert.equal(JSON.parse(read(config)).version, c.v);
  assert.equal(read('Cargo.toml').match(/^\[workspace\.package\]\s+version = "([^"]+)"/m)?.[1], c.v);
}

export function inventory(c, dir, names) {
  return ['# ' + repo + ' ' + c.tag + ' ' + c.commit, ...[...names].sort().map(name => {
    const path = join(dir, name), stat = lstatSync(path);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 &&
      stat.size > 0 && stat.size <= 1024 ** 3, 'Invalid release asset ' + name);
    return sha(readFileSync(path)) + '  ' + name;
  })].join('\n') + '\n';
}

export function digest(c, stage, dir, expected) {
  const names = c.stages[stage];
  assert.ok(Array.isArray(names));
  assert.deepEqual(readdirSync(dir).sort(), [...names].sort(), 'Unexpected artifact contents');
  const actual = sha(inventory(c, dir, names));
  if (expected !== undefined) assert.equal(actual, expected, 'Artifact digest mismatch');
  return actual;
}

export function validateManifest(c, dir) {
  const m = JSON.parse(read(join(dir, 'latest.json')));
  assert.equal(m.source_commit, c.commit);
  assert.equal(m.version, c.v);
  const base = 'https://github.com/' + repo + '/releases/download/' + c.tag + '/';
  const platform = 'windows-x86_64';
  const keys = [platform, platform + '-nsis', ...(c.beta ? [] : [platform + '-msi'])];
  assert.deepEqual(Object.keys(m.platforms).sort(), keys.sort());
  for (const key of keys) {
    const asset = m.platforms[key], file = c.packages[key.endsWith('-msi') ? 1 : 0];
    assert.equal(asset.url, base + file);
    assert.equal(asset.size, lstatSync(join(dir, file)).size);
    assert.match(asset.blake3, /^[0-9a-f]{64}$/);
    assert.equal(asset.signature, read(join(dir, file + '.sig')).trim());
    assert.ok(asset.signature.length > 0);
  }
  assert.equal(m.filters.url, base + 'filters.txt');
  assert.equal(m.filters.version, c.v);
  assert.ok(Number.isSafeInteger(m.filters.serial) && m.filters.serial > 0);
  assert.match(m.filters.blake3, /^[0-9a-f]{64}$/);
  assert.deepEqual(readFileSync(join(dir, 'filters.txt')), readFileSync('core-vault/src/default_filters.txt'));
}

function manifestPublicKey() {
  const raw = read('core-vault/src/updater.rs').match(/pub const CORE_UPDATE_PUBKEY_B64: &str = "([^"]+)"/)?.[1];
  return createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'),
    Buffer.from(raw, 'base64')]), type: 'spki', format: 'der' });
}

export function verifyRelease(c, dir, publicKey = manifestPublicKey()) {
  validateManifest(c, dir);
  for (const file of ['latest.json', 'SHA256SUMS.txt']) {
    assert.ok(verify(null, readFileSync(join(dir, file)), publicKey,
      Buffer.from(read(join(dir, file + '.sig')), 'base64')), 'Invalid release signature');
  }
  assert.equal(read(join(dir, 'SHA256SUMS.txt')), inventory(c, dir, [...c.stages.prepared, 'latest.json.sig']));
}

export function seal(c, dir, privateKey, publicKey) {
  validateManifest(c, dir);
  const detached = name => writeFileSync(join(dir, name + '.sig'),
    sign(null, readFileSync(join(dir, name)), privateKey).toString('base64'), { flag: 'wx' });
  detached('latest.json');
  writeFileSync(join(dir, 'SHA256SUMS.txt'), inventory(c, dir, [...c.stages.prepared, 'latest.json.sig']), { flag: 'wx' });
  detached('SHA256SUMS.txt');
  verifyRelease(c, dir, publicKey);
}

function prepare(c, dir) {
  const notes = git('tag', '-l', '--format=%(contents)', c.tag) || 'KUZGUN ' + c.tag;
  writeFileSync('notes.md', notes);
  const filters = 'core-vault/src/default_filters.txt';
  const serial = git('log', '-1', '--format=%ct', '--', filters);
  const args = ['run', '--locked', '-p', 'core-vault', '--example', 'release_tool', '--', 'prepare',
    '--tag', c.tag, '--repo', repo, '--source', c.commit, '--config', config,
    '--date', new Date().toISOString(), '--notes-file', 'notes.md', '--filters', filters,
    '--filter-serial', serial, '--out', dir, '--nsis', join(dir, c.packages[0])];
  if (!c.beta) args.push('--msi', join(dir, c.packages[1]));
  execFileSync('cargo', args, { stdio: 'inherit' });
  validateManifest(c, dir);
}

function main([command, stage, dir = 'payload']) {
  const c = context();
  switch (command) {
    case 'guard': return guard(c);
    case 'export': {
      const hash = digest(c, stage, dir);
      appendFileSync(process.env.GITHUB_OUTPUT, 'digest=' + hash + '\n');
      return;
    }
    case 'check':
      assert.match(process.env.EXPECTED ?? '', /^[a-f0-9]{64}$/);
      digest(c, stage, dir, process.env.EXPECTED);
      return;
    case 'collect': {
      mkdirSync(dir);
      for (const file of c.stages[stage]) {
        const source = stage === 'binary' ? 'target/release' :
          stage === 'android' ? 'android-client/app/build/outputs/apk/release' :
          file === c.zip ? 'desktop-client/dist' : 'target/release/bundle/' + (file.endsWith('.msi') ? 'msi' : 'nsis');
        assert.ok(lstatSync(join(source, file)).isFile());
        copyFileSync(join(source, file), join(dir, file));
      }
      return;
    }
    case 'prepare': return prepare(c, dir);
    case 'seal': {
      const seed = Buffer.from(process.env.KUZGUN_MANIFEST_KEY ?? '', 'base64');
      delete process.env.KUZGUN_MANIFEST_KEY;
      if (seed.length !== 32) throw new Error('Invalid manifest signing configuration');
      const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
        type: 'pkcs8', format: 'der' });
      seed.fill(0);
      return seal(c, dir, key, manifestPublicKey());
    }
    case 'verify': return verifyRelease(c, dir);
    default: throw new Error('Unknown release operation');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
