// What is noted when KUZGUN stops or freezes, told apart by part, and that Windows closing down is no crash.
// Runs without WebDriver, with synthetic vaults only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-Notes!6402';

describe('KUZGUN desktop — the notes about unexpected stops', function () {
  this.timeout(240000);
  let app;
  const notes = () => {
    const file = join(app.data, 'crash.txt');
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  };
  const lastRun = () => join(app.data, 'last-run.json');

  before(async () => {
    app = await startStandalone(PASSWORD, { name: 'notes', port: 0 });
    await app.restart();
    await app.waitFor('#address-bar');
  });
  after(() => app?.stop());

  it('says that the interface froze, not a page, and says a long freeze once', async () => {
    rmSync(join(app.data, 'crash.txt'), { force: true });
    await app.call('e2e_freeze_interface', { seconds: 45 });
    // The engine reports no freeze of a page that is being debugged.
    app.detach();
    await until('the note', () => notes().length, { timeout: 45000, interval: 1000 });
    await sleep(20000);
    await app.reattach();
    await app.waitFor('#address-bar', 40000);
    assert.deepEqual(notes().map((l) => l.split(' | ').slice(2).join(' | ').replace(/ 0x\w+$/, '')), ['interface | frozen']);
    assert.ok(await app.evaluate(`!!document.querySelector('#address-bar')`), 'it answers again, and nothing was closed');
  });

  it('knows a program that broke from one that was cut off, by what Windows wrote', async () => {
    rmSync(join(app.data, 'crash.txt'), { force: true });
    const [pid] = app.pids();
    app.call('e2e_break').catch(() => {});
    await until('the end of the program', () => !app.pids().includes(pid), { timeout: 30000 });
    // Windows writes the entry when its own report is done.
    await sleep(3000);
    await app.restart(undefined, { crash: true });
    const [line] = await until('the note', () => (notes().length ? notes() : null), { timeout: 10000 });
    assert.match(line, /^\d{4}-\d\d-\d\d \d\d:\d\d \| \d+\.\d+\.\d+[^|]* \| program \| crashed 0xc0000005 in \w+\.(dll|exe)$/i);
    assert.equal(notes().length, 1);
  });

  it('says when a run that was cut off was last seen', async () => {
    rmSync(join(app.data, 'crash.txt'), { force: true });
    await app.restart(undefined, { crash: true });
    const [line] = await until('the note', () => (notes().length ? notes() : null), { timeout: 10000 });
    assert.match(line, / \| run \| ended without closing; last seen \d{4}-\d\d-\d\d \d\d:\d\d$/);
  });

  it('takes Windows closing down for an ordinary end', async () => {
    rmSync(join(app.data, 'crash.txt'), { force: true });
    assert.ok(existsSync(lastRun()));
    const [pid] = app.pids();
    // What Windows sends to every window when the user signs out or shuts down; only to this copy here.
    execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Name U -Namespace K -MemberDefinition '[DllImport("user32")] public static extern IntPtr SendMessageTimeoutW(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);'
      $all = (& '${join(ROOT, 'scripts', 'windows-of.ps1')}' -RootId ${pid} | ConvertFrom-Json) | Where-Object pid -eq ${pid}; $r = [IntPtr]::Zero
      if (-not $all) { throw 'no window' }
      foreach ($w in $all) { [void][K.U]::SendMessageTimeoutW([IntPtr]$w.hwnd, 0x11, [IntPtr]::Zero, [IntPtr]::Zero, 2, 5000, [ref]$r); if ($r -eq [IntPtr]::Zero) { throw 'refused' } }
      foreach ($w in $all) { [void][K.U]::SendMessageTimeoutW([IntPtr]$w.hwnd, 0x16, [IntPtr]1, [IntPtr]::Zero, 2, 5000, [ref]$r) }`], { stdio: 'pipe' });
    await until('the end', () => !app.pids().includes(pid), { timeout: 15000 });
    assert.equal(existsSync(lastRun()), false, 'the mark is taken away');
    await app.restart(undefined, { crash: true });
    await sleep(1500);
    assert.deepEqual([JSON.parse(readFileSync(lastRun(), 'utf8')).cut_off, notes()], [0, []]);
  });
});
