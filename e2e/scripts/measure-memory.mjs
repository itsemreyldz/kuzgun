// Measures how much memory KUZGUN and its page processes hold with a fixed set of tabs open.
// A developer tool, not a test: it prints numbers and compares engine switches; it asserts nothing.
//
//   node scripts/measure-memory.mjs [--tabs 8] [--sites 8] [--settle 40] [--runs 2] [--args "--a --b"] [--args "--c"] ...
//
// Each `--args` is one configuration (an empty first one, the baseline, is always run). The switches
// are handed to the test build through WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS, so they stack on the
// ones the app sets itself. Memory is the private working set of every process of the copy under test
// (the shell, the engine's browser, GPU, utility and page processes): what Task Manager adds up.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { sleep, until } from '../test/helpers.mjs';
import { startStandalone } from '../test/standalone.mjs';

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at < 0 ? fallback : argv[at + 1];
};
const all = (name) => argv.flatMap((a, i) => (a === `--${name}` ? [argv[i + 1]] : []));
const TABS = Number(option('tabs', 8));
const SITES = Number(option('sites', TABS));
const SETTLE = Number(option('settle', 40));
const RUNS = Number(option('runs', 2));
const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const PORT = 9377;

/** A page with a body of a few thousand nodes, a drawn canvas and some script memory. */
const page = (host) => `<!doctype html><meta charset="utf-8"><title>${host}</title>
<body style="font:14px sans-serif"><h1>${host}</h1><div id="list"></div><canvas id="c" width="1200" height="700"></canvas>
<script>
const list = document.getElementById('list');
for (let i = 0; i < 3000; i++) { const p = document.createElement('p'); p.textContent = 'satır ' + i + ' ' + 'lorem ipsum '.repeat(6); list.appendChild(p); }
const c = document.getElementById('c').getContext('2d');
for (let i = 0; i < 400; i++) { c.fillStyle = 'hsl(' + (i * 7) + ',70%,50%)'; c.fillRect((i * 37) % 1100, (i * 53) % 650, 90, 60); }
window.keep = Array.from({ length: 200000 }, (_, i) => ({ i, s: 'x' + i }));
</script>`;

const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(page(req.headers.host));
});
const port = await new Promise((done) => server.listen(0, '127.0.0.1', () => done(server.address().port)));

/** Private working set, in MB, of the copy's processes and everything they started. */
function memory(roots) {
  const script = `
    $perf = @{}; Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | ForEach-Object { $perf[[int]$_.IDProcess] = [double]$_.WorkingSetPrivate }
    $kids = @{}; Get-CimInstance Win32_Process | ForEach-Object { $kids[[int]$_.ParentProcessId] += @([int]$_.ProcessId) }
    $seen = @{}; $todo = [System.Collections.Queue]::new(); ${roots.map((r) => `$todo.Enqueue(${r})`).join('; ')}
    while ($todo.Count) { $p = $todo.Dequeue(); if ($seen[$p]) { continue }; $seen[$p] = $true; foreach ($k in $kids[$p]) { $todo.Enqueue($k) } }
    $total = 0; foreach ($p in $seen.Keys) { $total += $perf[[int]$p] }
    [math]::Round($total / 1MB, 1).ToString([cultureinfo]::InvariantCulture); $seen.Count`;
  const [total, count] = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
  return { mb: total, processes: count };
}

async function once(extra) {
  const app = await startStandalone(PASSWORD, { name: 'memory', port: PORT, env: { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT} ${extra}`.trim() } });
  try {
    await app.restart();
    for (let n = 0; n < TABS; n++) {
      if (n > 0) await app.click('[aria-label="Yeni sekme"]:not([role="tab"])');
      // Several tabs of one site (the way people really browse) can share an engine process.
      await app.type('#address-bar', `http://site${n % SITES}.localhost:${port}/?tab=${n}`);
      await app.enter();
      await until(`tab ${n} loaded`, async () => (await app.call('e2e_views')).some((v) => v.url.includes(`tab=${n}`) && v.visible), { timeout: 30000, interval: 300 });
      await sleep(800);
    }
    const loaded = memory(app.pids());
    await sleep(SETTLE * 1000);
    const settled = memory(app.pids());
    return { loaded, settled };
  } finally {
    app.stop();
    await sleep(2000);
  }
}

const configs = ['', ...all('args')];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
console.log(`${TABS} tabs on ${SITES} sites (a synthetic page each), ${SETTLE} s settle, ${RUNS} run(s) per configuration`);
const base = {};
for (const extra of configs) {
  const loaded = [];
  const settled = [];
  let processes = 0;
  for (let run = 0; run < RUNS; run++) {
    const r = await once(extra);
    loaded.push(r.loaded.mb);
    settled.push(r.settled.mb);
    processes = r.settled.processes;
  }
  const row = { loaded: median(loaded), settled: median(settled) };
  if (extra === '') Object.assign(base, row);
  const delta = extra === '' ? '' : `  (${(((row.settled - base.settled) / base.settled) * 100).toFixed(1)} % vs baseline after settling)`;
  console.log(`${extra || '(baseline)'}\n   loaded ${row.loaded} MB   settled ${row.settled} MB   processes ${processes}   runs ${settled.join(' / ')}${delta}`);
}
server.close();
