// The engine that dies again and again: KUZGUN comes back twice by itself, then it asks. Runs without WebDriver.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

describe('KUZGUN desktop — the engine dies again and again', function () {
  this.timeout(180000);
  let app;
  const shell = (...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8' }).trim();
  const box = (press = 0) => shell('-File', join(ROOT, 'scripts', 'press-dialog.ps1'), '-ProcessId', String(app.pids()[0]), '-Press', String(press));
  /** The engine processes this copy started, and nobody else's. */
  const engine = () => shell('-Command', `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe' AND ParentProcessId=${app.pids()[0] ?? 0}" | % { $_.ProcessId }`).split(/\s+/).filter(Boolean).map(Number);
  const kill = async () => {
    const running = await until('an engine', () => engine()[0], { timeout: 20000, interval: 400 });
    process.kill(running);
  };
  /** Kill it and wait for the KUZGUN that comes after. */
  const comesBack = async () => {
    const [before] = app.pids();
    await kill();
    await until('another KUZGUN', () => app.pids().length === 1 && app.pids()[0] !== before, { timeout: 20000, interval: 400 });
  };

  before(async () => {
    app = await startStandalone('Zq7!mTr-4Vx#Lw9pRb2', { name: 'comeback', port: 0 });
    await app.restart();
    await app.waitFor('#address-bar');
    await app.type('#address-bar', 'http://127.0.0.1:9/');
    await app.enter();
    await until('a page of its own', async () => (await app.call('e2e_views')).some((v) => v.label.startsWith('pane-')));
  });
  after(() => app?.stop());

  it('comes back twice by itself', async () => {
    await comesBack();
    await comesBack();
    assert.equal(box(), '');
  });

  it('asks the third time and stays as it is until it is answered', async () => {
    const [before] = app.pids();
    await kill();
    assert.match(await until('the question', () => box(), { timeout: 15000, interval: 400 }), /üç kez durdu[\s\S]*Kasanız kilitlendi/);
    await sleep(3000);
    assert.deepEqual(app.pids(), [before], 'nothing was started again');
  });

  it('starts again when asked to, and counts anew', async () => {
    const [before] = app.pids();
    box(4);
    await until('another KUZGUN', () => app.pids().length === 1 && app.pids()[0] !== before, { timeout: 20000, interval: 400 });
    await comesBack();
    assert.equal(box(), '');
  });

  it('closes when the user has had enough', async () => {
    await comesBack();
    await kill();
    await until('the question', () => box(), { timeout: 15000, interval: 400 });
    box(2);
    await until('closed', () => app.pids().length === 0, { timeout: 10000, interval: 400 });
  });
});
