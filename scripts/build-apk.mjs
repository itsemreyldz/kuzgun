#!/usr/bin/env node
// Builds the signed Android APKs, one per processor type:
//   1. the Rust core for three ABIs, and its Kotlin bindings,
//   2. `gradle assembleRelease` (plus the unit tests),
//   3. signing and verification with the Android build tools.
//
// Signing key, from the environment (never from the repository):
//   KUZGUN_KEYSTORE           path of the keystore file
//   KUZGUN_KEYSTORE_PASSWORD  its password (also the key's)
//   KUZGUN_KEY_ALIAS          the key's name, default "kuzgun"
// Without them a one-time key is made and thrown away. Such an APK installs, but no
// later version can update it; its file name says so. To make the permanent key once
// (keep the file and password safe, losing them ends updates for every install):
//   keytool -genkeypair -keystore kuzgun-android.jks -alias kuzgun -keyalg RSA -keysize 4096 -validity 10000

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const project = join(root, 'android-client');
const out = join(root, 'dist', 'android');
const windows = process.platform === 'win32';
const exe = (name) => (windows ? `${name}.exe` : name);

const first = (candidates, what) => {
  const found = candidates.find((c) => c && existsSync(c));
  if (!found) throw new Error(`${what} not found; node scripts/doctor.mjs says what to install`);
  return found;
};
const newest = (dir) => {
  const names = existsSync(dir) ? readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : [];
  return names.length ? join(dir, names.at(-1)) : null;
};

const adoptium = windows ? newest('C:\\Program Files\\Eclipse Adoptium') : null;
const javaHome = first([process.env.JAVA_HOME, adoptium], 'A JDK (17 or newer)');
const sdk = first(
  [process.env.ANDROID_HOME, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Android', 'Sdk'), join(homedir(), 'Android', 'Sdk')],
  'The Android SDK',
);
const ndk = first([process.env.ANDROID_NDK_HOME, newest(join(sdk, 'ndk'))], 'The Android NDK');
const buildTools = first([newest(join(sdk, 'build-tools'))], 'The Android build tools');
const cmake = newest(join(sdk, 'cmake'));

const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: sdk,
  ANDROID_NDK_HOME: ndk,
  PATH: [cmake && join(cmake, 'bin'), process.env.PATH].filter(Boolean).join(windows ? ';' : ':'),
};
// Neither Cargo nor Gradle needs the identity used by the local signing step.
for (const key of ['ANDROID_KEYSTORE_BASE64', 'KUZGUN_KEYSTORE', 'KUZGUN_KEYSTORE_PASSWORD',
  'KUZGUN_KEY_ALIAS', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'KUZGUN_SIGN_PASSWORD']) delete env[key];
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', cwd: root, env, ...options });
const java = join(javaHome, 'bin', exe('java'));
const step = (text) => console.log(`\n== ${text}`);

step('Rust core for Android');
const jni = join(project, 'app', 'src', 'main', 'jniLibs');
run('cargo', ['ndk', '-t', 'arm64-v8a', '-t', 'armeabi-v7a', '-t', 'x86_64', '-P', '26', '-o', jni, 'build', '--locked', '-p', 'core-vault', '--release', '--features', 'uniffi']);

step('Kotlin bindings');
// Read from a build for this computer: the release profile strips what the generator needs.
run('cargo', ['build', '--locked', '-p', 'core-vault', '--features', 'uniffi']);
const hostLibrary = windows ? 'core_vault.dll' : process.platform === 'darwin' ? 'libcore_vault.dylib' : 'libcore_vault.so';
const bindings = join(project, 'app', 'src', 'main', 'java');
rmSync(join(bindings, 'uniffi'), { recursive: true, force: true });
run('cargo', ['run', '--locked', '-q', '-p', 'core-vault', '--features', 'bindgen', '--bin', 'uniffi-bindgen', '--', 'generate', '--library', join(root, 'target', 'debug', hostLibrary), '--language', 'kotlin', '--no-format', '--out-dir', bindings]);

step('Gradle: unit tests and release build');
rmSync(join(project, 'app', 'build', 'outputs'), { recursive: true, force: true });
run(java, ['-jar', join(project, 'gradle', 'wrapper', 'gradle-wrapper.jar'), 'testDebugUnitTest', 'assembleRelease', '--no-daemon'], { cwd: project });

if (process.argv.includes('--unsigned')) process.exit(0);
step('Signing');
const version = JSON.parse(readFileSync(join(root, 'desktop-client', 'src-tauri', 'tauri.conf.json'), 'utf8')).version;
const apksigner = join(buildTools, 'lib', 'apksigner.jar');
let keystore = process.env.KUZGUN_KEYSTORE;
let password = process.env.KUZGUN_KEYSTORE_PASSWORD;
const alias = process.env.KUZGUN_KEY_ALIAS || 'kuzgun';
const temporary = !keystore;
let scratch = null;
if (temporary) {
  scratch = mkdtempSync(join(tmpdir(), 'kuzgun-sign-'));
  keystore = join(scratch, 'once.jks');
  password = randomBytes(24).toString('base64url');
  run(join(javaHome, 'bin', exe('keytool')), ['-genkeypair', '-keystore', keystore, '-alias', alias, '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000', '-dname', 'CN=KUZGUN temporary', '-storepass:env', 'KUZGUN_SIGN_PASSWORD'], { env: { ...env, KUZGUN_SIGN_PASSWORD: password }, stdio: 'ignore' });
} else if (!password) {
  throw new Error('KUZGUN_KEYSTORE is set but KUZGUN_KEYSTORE_PASSWORD is not');
}

try {
  mkdirSync(out, { recursive: true });
  for (const old of readdirSync(out)) if (old.endsWith('.apk')) rmSync(join(out, old));
  const built = join(project, 'app', 'build', 'outputs', 'apk', 'release');
  const names = { 'arm64-v8a': 'arm64', 'armeabi-v7a': 'armv7', x86_64: 'x86_64' };
  for (const [abi, short] of Object.entries(names)) {
    const unsigned = join(built, `app-${abi}-release-unsigned.apk`);
    const signed = join(out, `KUZGUN_${version}_${short}${temporary ? '_temporary-key' : ''}.apk`);
    copyFileSync(unsigned, signed);
    run(java, ['-jar', apksigner, 'sign', '--ks', keystore, '--ks-key-alias', alias, '--ks-pass', 'env:KUZGUN_SIGN_PASSWORD', '--key-pass', 'env:KUZGUN_SIGN_PASSWORD', '--v4-signing-enabled', 'false', signed], { env: { ...env, KUZGUN_SIGN_PASSWORD: password } });
    run(java, ['-jar', apksigner, 'verify', signed]);
    console.log(`ok ${signed}`);
  }
} finally {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
}
if (temporary) console.log('\nSigned with a one-time key: fine for trying out, not for publishing.');
