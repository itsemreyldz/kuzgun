// How much Windows' text input process (ctfmon.exe) keeps after pages are opened and closed. It never gives that back
// before the person signs out, so a page that leaves something there costs memory all day (docs/lykia/DENEYLER.md).
// A developer tool: it brings its own window to the front, so leave the keyboard alone for half a minute.
//   node scripts/measure-text-input.mjs [test exe] [pages, 60]
// Ends with 1 above 3 MiB, as the engine's ordinary way does today, and with 2 when the window was not in front. For the
// other way (Settings › Performance, "Optimized") set KUZGUN_E2E_DRAWING=optimized.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { sleep } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const [program, pages = '60'] = process.argv.slice(2);
const shell = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();
const kept = () => Number(shell('(Get-Process ctfmon | Measure-Object PrivateMemorySize64 -Sum).Sum')) / 1024 / 1024;
// A text field that takes the keyboard, and two names for one server: what a day of searching looks like.
const site = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<title>field</title><input autofocus>'));
const port = await new Promise((done) => site.listen(0, '127.0.0.1', () => done(site.address().port)));

const app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'text-input', port: 0, program: program || undefined });
try {
  await app.restart();
  await app.waitFor('#address-bar');
  // Windows gives the front only to a program that shares the input of the one in front.
  const window = (then) => shell(`Add-Type -Namespace K -Name W -MemberDefinition '
    [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p); [DllImport("user32.dll")] public static extern bool BringWindowToTop(System.IntPtr h);
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool on); [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();'
    $p = [uint32]0; $t = [K.W]::GetWindowThreadProcessId([K.W]::GetForegroundWindow(), [ref]$p); ${then}`);
  window(`$h = (Get-Process -Id ${app.pids()[0]}).MainWindowHandle; $me = [K.W]::GetCurrentThreadId()
    [void][K.W]::AttachThreadInput($me, $t, $true); [void][K.W]::BringWindowToTop($h); [void][K.W]::SetForegroundWindow($h); [void][K.W]::AttachThreadInput($me, $t, $false)`);
  const front = () => window('$p');
  await sleep(1500);
  const before = kept();
  for (let n = 0; n < Number(pages); n++) {
    if (n) await app.evaluate(`document.querySelector('[aria-label="Yeni sekme"]:not([role="tab"])').click()`);
    await sleep(120);
    await app.type('#address-bar', `http://${n % 2 ? 'localhost' : '127.0.0.1'}:${port}/${n}`);
    await app.enter();
    await sleep(280);
    if (n) await app.evaluate(`document.querySelector('[role=tab][aria-selected=true]').parentElement.querySelector('button[aria-label$="sekmesini kapat"]').click()`);
    await sleep(60);
  }
  const inFront = app.pids().includes(Number(front()));
  await sleep(1000);
  const grown = kept() - before;
  console.log(JSON.stringify({ pages: Number(pages), inFront, before: +before.toFixed(1), grownMiB: +grown.toFixed(2) }));
  // Behind another window nothing is recorded: such a run proves nothing.
  process.exitCode = !inFront ? 2 : grown > 3 ? 1 : 0;
} finally {
  await app.stop();
  site.closeAllConnections();
  site.close();
}
