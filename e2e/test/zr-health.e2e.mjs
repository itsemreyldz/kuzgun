// `kuzgun://health` over the real engine: real processes, a real sleep and a real report file.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { invoke, panes, session, shot, typeAddress, until, visiblePanes } from './helpers.mjs';
import { PICK_DIR } from './hooks.mjs';
import { startSite } from './server.mjs';

const REPORT = join(PICK_DIR, 'kuzgun-hata-raporu.txt');

const $ = (selector) => session.browser.$(selector);
const press = async (selector) => {
  const element = await $(selector);
  await element.waitForClickable({ timeout: 15000 });
  await element.click();
};
const textOf = async (selector) => (await $(selector)).getText();

let site;

describe('KUZGUN desktop — system health', function () {
  before(async () => {
    site = await startSite();
    rmSync(REPORT, { force: true });
  });
  after(() => site.close());

  it('measures the open pages and the engine, and puts a tab to sleep', async () => {
    await press('[aria-label="Yeni sekme"]:not([role="tab"])');
    await typeAddress(new URL('/makale', site.url).href);
    await until('the article', async () => (await visiblePanes()).some((v) => v.title === 'Uzun Makale'), { timeout: 30000 });
    await press('[aria-label="Yeni sekme"]:not([role="tab"])');
    await typeAddress('kuzgun://health');
    await $('[data-testid="health"]').waitForDisplayed({ timeout: 15000 });

    await until('a total', async () => /Toplam: [\d.]+ MiB bellek/.test(await textOf('[data-testid="health-total"]')), { timeout: 20000 });
    const tabs = '//section[@aria-label="Sekmeler"]';
    await until('the article is measured', async () => /Uzun Makale\s+[\d.]+ MiB bellek/.test(await textOf(tabs)), { timeout: 20000 });
    const engine = await textOf('//section[@aria-label="Motor ve çekirdek"]');
    assert.match(engine, /KUZGUN çekirdeği\s+[\d.]+ MiB/);
    assert.match(engine, /Motor ana süreci\s+[\d.]+ MiB/);
    await shot('sistem-durumu');

    // The numbers are Windows' own: compare the shell's with what the system reports.
    const own = (await invoke('health_snapshot')).processes.find((p) => p.pid === session.pid);
    const told = Number(execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${session.pid}).PrivateMemorySize64`], { encoding: 'utf8' }));
    console.log(`      shell: ${(own.memory / 1048576).toFixed(1)} MiB here, ${(told / 1048576).toFixed(1)} MiB by Windows`);
    assert.ok(Math.abs(own.memory - told) < Math.max(told * 0.2, 4 * 1048576), 'the shell memory figure is off');

    const before = (await panes()).length;
    await press('[aria-label="Uyut: Uzun Makale"]');
    await until('its page is gone', async () => (await panes()).length === before - 1, { timeout: 15000 });
    await until('it says so', async () => /Uzun Makale\s+uyuyor/.test(await textOf(tabs)));
  });

  it('writes a report that names no page, address or error text of a person', async () => {
    await session.browser.execute(() => {
      window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('cannot load https://gizli.example/hesap for "Ayşe"') }));
    });
    await press('button=Raporu göster');
    await until('the report', async () => /Version: \d/.test(await textOf('[data-testid="report"]')));
    await press('button=Dosyaya kaydet');
    await until('the file', () => existsSync(REPORT) && readFileSync(REPORT, 'utf8').includes('Version:'), { timeout: 15000 });
    const report = readFileSync(REPORT, 'utf8');
    assert.match(report, /Engine: \d+\./);
    assert.match(report, /window · TypeError · cannot load <address> for <text>/);
    for (const secret of ['gizli.example', 'Ayşe', '127.0.0.1', 'Uzun Makale', 'Users']) {
      assert.ok(!report.includes(secret), `the report holds "${secret}"`);
    }
  });
});
