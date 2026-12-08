// `node scripts/doctor.mjs` — says what this machine can build, in one go. Nothing is installed.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const ANDROID_TARGETS = ['aarch64-linux-android', 'armv7-linux-androideabi', 'x86_64-linux-android'];

function run(cmd, args = ['--version']) {
  try {
    // `shell` so that Windows finds .cmd shims such as npm and gradle.
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' }).trim();
  } catch {
    return null;
  }
}
const version = (out) => out?.match(/\d+\.\d+(\.\d+)?/)?.[0] ?? null;
const firstDir = (...paths) => paths.find((p) => p && existsSync(p)) ?? null;

export function inspect() {
  const targets = (run('rustup', ['target', 'list', '--installed']) ?? '').split(/\s+/);
  const sdk = firstDir(process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'AppData', 'Local', 'Android', 'Sdk'), join(homedir(), 'Android', 'Sdk'));
  const ndk = process.env.NDK_HOME && existsSync(process.env.NDK_HOME) ? process.env.NDK_HOME : sdk && existsSync(join(sdk, 'ndk')) ? join(sdk, 'ndk', readdirSync(join(sdk, 'ndk')).sort().pop() ?? '') : null;
  const local = (name) => existsSync(join(ROOT, 'e2e', 'node_modules', name)) || existsSync(join(ROOT, 'shared-ui', 'node_modules', name));

  const adoptium = join(process.env.ProgramFiles ?? '', 'Eclipse Adoptium');
  const java = version(run('java', ['-version'])) ?? (process.env.JAVA_HOME ? 'JAVA_HOME set' : null) ?? (existsSync(adoptium) ? readdirSync(adoptium).sort().pop() ?? null : null);
  // A winget install only reaches PATH in terminals opened afterwards.
  const winget = join(homedir(), 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe');
  const ffmpeg = version(run('ffmpeg', ['-version'])) ?? (existsSync(winget) ? version(run(winget, ['-version'])) : null);

  // [group, name, found, what to do when missing]
  return [
    ['desktop', 'Node.js', version(run('node')), 'Node 22 or newer'],
    ['desktop', 'npm', version(run('npm')), 'comes with Node'],
    ['desktop', 'Rust (cargo)', version(run('cargo')), 'https://rustup.rs'],
    ['desktop', 'interface packages', existsSync(join(ROOT, 'shared-ui', 'node_modules')) ? 'installed' : null, 'npm ci in shared-ui'],
    ['e2e', 'tauri-driver', run('tauri-driver', ['--help']) !== null ? 'installed' : null, 'cargo install tauri-driver --locked'],
    ['e2e', 'msedgedriver', existsSync(join(ROOT, 'e2e', 'drivers', 'msedgedriver.exe')) ? 'installed' : null, 'put it in e2e/drivers, matching the WebView2 version'],
    ['e2e', 'WebdriverIO', local('webdriverio') ? 'installed' : null, 'npm ci in e2e'],
    ['android', 'Java (JDK 17+)', java, 'install a JDK and set JAVA_HOME'],
    ['android', 'Android SDK', sdk, 'install the command-line tools and set ANDROID_HOME'],
    ['android', 'Android NDK', ndk, 'sdkmanager "ndk;<version>", then set NDK_HOME'],
    ['android', 'Rust Android targets', ANDROID_TARGETS.every((t) => targets.includes(t)) ? 'installed' : null, `rustup target add ${ANDROID_TARGETS.join(' ')}`],
    ['android', 'cargo-ndk', version(run('cargo', ['ndk', '--version'])), 'cargo install cargo-ndk --locked'],
    ['video', 'FFmpeg', ffmpeg, 'install FFmpeg and put it on PATH'],
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = inspect();
  for (const [group, name, found, hint] of rows) console.log(`${found ? 'ok     ' : 'missing'} ${group.padEnd(8)} ${name.padEnd(22)} ${found ?? `→ ${hint}`}`);
  // Only the desktop group is required to work on the app; the rest unlock extra steps.
  const blocked = rows.filter(([group, , found]) => group === 'desktop' && !found);
  process.exit(blocked.length ? 1 : 0);
}
