import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { context, digest, inventory } from './chain.mjs';

const c = context();
digest(c, 'android', 'payload', process.env.EXPECTED ?? '');
const { ANDROID_KEYSTORE_BASE64: key, ANDROID_KEYSTORE_PASSWORD: password, ANDROID_KEY_ALIAS: alias } = process.env;
if (!key || !password) throw new Error('Permanent Android signing identity required');
const tools = join(process.env.ANDROID_HOME, 'build-tools', '36.0.0');
const jar = join(tools, 'lib', 'apksigner.jar');
const exe = process.platform === 'win32' ? '.exe' : '';
const java = join(process.env.JAVA_HOME, 'bin', 'java' + exe);
for (const name of c.stages.android) {
  const abi = name.slice('app-'.length, -'-release-unsigned.apk'.length);
  const info = execFileSync(join(tools, 'aapt' + exe), ['dump', 'badging', join('payload', name)],
    { env: {}, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const pkg = info.split(/\r?\n/)[0];
  if (!pkg.startsWith("package: name='com.kuzgun.browser' ") ||
      !pkg.includes("versionName='" + c.v + "'") ||
      info.match(/^native-code: (.+)$/m)?.[1].trim() !== "'" + abi + "'") {
    throw new Error('APK identity, ABI or version mismatch');
  }
}
const scratch = mkdtempSync(join(tmpdir(), 'kuzgun-sign-'));
const store = join(scratch, 'android.jks');
try {
  mkdirSync('signed');
  writeFileSync(store, Buffer.from(key, 'base64'), { mode: 0o600, flag: 'wx' });
  for (const [i, name] of c.apk.entries()) {
    const output = join('signed', name);
    execFileSync(java, ['-jar', jar, 'sign', '--ks', store, '--ks-key-alias', alias || 'kuzgun',
      '--ks-pass', 'env:KZ_PASS', '--key-pass', 'env:KZ_PASS', '--v4-signing-enabled', 'false',
      '--out', output, join('payload', c.stages.android[i])],
    { env: { KZ_PASS: password }, stdio: 'ignore' });
    execFileSync(java, ['-jar', jar, 'verify', output], { env: {}, stdio: 'ignore' });
  }
  writeFileSync('signed/SHA256SUMS-android.txt', inventory(c, 'signed', c.apk));
} catch {
  throw new Error('Android signing or verification failed');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
