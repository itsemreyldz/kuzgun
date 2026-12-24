// Run after building the release_tool example. Only ephemeral test identities are used.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { context, digest, repo, verifyRelease } from './chain.mjs';

const tool = resolve(process.env.CARGO_TARGET_DIR || 'target', 'debug', 'examples',
  process.platform === 'win32' ? 'release_tool.exe' : 'release_tool');
const cli = resolve('scripts/release/chain.mjs');
const b64 = x => Buffer.from(x).toString('base64');
const raw = key => key.export({ type: 'spki', format: 'der' }).subarray(-32);

for (const tag of ['v3.1.0', 'v3.1.0-beta.1']) {
  test('real release helper and manifest signer interoperate for ' + tag, t => {
    const root = mkdtempSync(join(tmpdir(), 'kz-sign-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const dir = join(root, 'payload'), src = join(root, 'core-vault', 'src');
    mkdirSync(dir);
    mkdirSync(src, { recursive: true });
    copyFileSync('core-vault/src/default_filters.txt', join(src, 'default_filters.txt'));
    const env = { GITHUB_REPOSITORY: repo, GITHUB_EVENT_NAME: 'push', GITHUB_SHA: 'a'.repeat(40),
      GITHUB_REF_NAME: tag, GITHUB_REF: 'refs/tags/' + tag };
    const c = context(env);
    const id = randomBytes(8), installer = generateKeyPairSync('ed25519'), manifest = generateKeyPairSync('ed25519');
    const pubkey = b64('untrusted comment: test\n' + b64(Buffer.concat([Buffer.from('Ed'), id, raw(installer.publicKey)])));
    writeFileSync(join(root, 'app.json'), JSON.stringify({ version: c.v, plugins: { updater: { pubkey } } }));
    writeFileSync(join(root, 'notes.md'), 'Local test');
    writeFileSync(join(src, 'updater.rs'), 'pub const CORE_UPDATE_PUBKEY_B64: &str = "' + b64(raw(manifest.publicKey)) + '";');
    for (const name of c.packages) {
      const bytes = randomBytes(64);
      const sig = sign(null, createHash('blake2b512').update(bytes).digest(), installer.privateKey);
      const comment = 'timestamp:1700000000\tfile:' + name + '\tversion:' + c.v;
      const global = sign(null, Buffer.concat([sig, Buffer.from(comment)]), installer.privateKey);
      const packet = b64(Buffer.concat([Buffer.from('ED'), id, sig]));
      writeFileSync(join(dir, name), bytes);
      writeFileSync(join(dir, name + '.sig'), b64('untrusted comment: test\n' + packet +
        '\ntrusted comment: ' + comment + '\n' + b64(global) + '\n'));
    }
    writeFileSync(join(dir, c.zip), 'portable test');
    const prepare = () => execFileSync(tool, ['prepare', '--config', 'app.json', '--repo', repo, '--tag', tag,
      '--source', c.commit, '--date', '2026-01-01T00:00:00Z', '--notes-file', 'notes.md',
      '--filters', 'core-vault/src/default_filters.txt', '--filter-serial', '42', '--out', dir,
      '--nsis', join(dir, c.packages[0]), ...(c.beta ? [] : ['--msi', join(dir, c.packages[1])])],
    { cwd: root, env, stdio: 'pipe' });
    prepare();
    digest(c, 'prepared', dir);
    const seed = manifest.privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32);
    const run = key => execFileSync(process.execPath, [cli, 'seal'], {
      cwd: root, env: { ...env, KUZGUN_MANIFEST_KEY: key }, stdio: 'pipe' });
    assert.throws(() => run(''));
    run(b64(seed));
    verifyRelease(c, dir, manifest.publicKey);
    digest(c, 'release', dir);
    const path = join(dir, c.packages[0]), bytes = readFileSync(path);
    bytes[0] ^= 1;
    writeFileSync(path, bytes);
    assert.throws(prepare, /installer verification failed/);
  });
}
