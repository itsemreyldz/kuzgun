// Memory of another installed Chromium browser on the pages profile-release.mjs uses, for a comparison.
// Usage: node other-browser.mjs <browser exe> <new output dir>
// The browser runs with a new, empty profile inside the output directory; the person's own profile is never opened.
// Every page is brought to the front once and stays loaded, as in the "compare" runs of KUZGUN.
import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from '../test/standalone.mjs';
import { sleep, until } from '../test/helpers.mjs';

const [binary, output] = process.argv.slice(2);
if (!binary || !output || existsSync(output)) throw Error('Expected a browser and a new directory');
mkdirSync(output);
const profile = join(resolve(output), 'profile');
const log = (kind, data) => appendFileSync(join(output, 'profile.jsonl'), JSON.stringify({ kind, ...data }) + '\n');
const site = createServer((req, res) => {
  const id = Number(new URL(req.url, 'http://localhost').pathname.slice(1)) || 0;
  res.setHeader('content-type', 'text/html');
  res.end('<title>bench-' + id + '</title><main></main><script>const m=document.querySelector("main");for(let i=0;i<600;i++)m.append(document.createElement("p")).textContent="local row "+i;window.rows=Array.from({length:8000},(_,i)=>({i,text:"item"+i}));</script>');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + site.address().port + '/';
// From an elevated prompt a Chromium browser starts itself again without the rights and leaves: we would lose sight of it.
const child = spawn(binary, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--do-not-de-elevate', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
let browser;

async function sample(scenario) {
  await sleep(2200);
  const script = fileURLToPath(new URL('./sample-tree.ps1', import.meta.url));
  const data = JSON.parse(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-RootId', String(child.pid), '-Child', basename(binary)], { encoding: 'utf8', windowsHide: true }));
  log('sample', { scenario, root: child.pid, ...data });
}

try {
  const [port, path] = await until('the browser endpoint', () => {
    if (child.exitCode !== null) throw Error('exited ' + child.exitCode);
    return readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/);
  }, { interval: 50, timeout: 25000 });
  browser = await connect(`ws://127.0.0.1:${port}${path}`);
  // A new profile is busy with itself for a while; KUZGUN's sample is taken after the vault is open.
  await sleep(20000);
  await sample('empty');
  const targets = [];
  for (let n = 1; n <= 24; n++) {
    const reply = await browser.send('Target.createTarget', { url: base + n });
    targets.push(reply.result.targetId);
    await until('page ' + n, async () => (await browser.send('Target.getTargets')).result.targetInfos.some((t) => t.targetId === reply.result.targetId && t.title === 'bench-' + n), { interval: 20 });
    if ([1, 5, 10, 24].includes(n)) await sample('tabs-' + n);
  }
  for (const targetId of targets.slice(1)) await browser.send('Target.closeTarget', { targetId });
  await sample('one-after-close');
} finally {
  await Promise.race([browser?.send('Browser.close').catch(() => {}), sleep(3000)]);
  if (child.exitCode === null) child.kill();
  site.close();
  site.closeAllConnections?.();
}
