// How pages are drawn (Settings › Performance, drawing.rs): the choice is kept on this computer, a restart carries it
// out, and an assistive tool holds "Automatic" back. Whether the engine did as told is read from the windows it made.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';
import { startSite } from './server.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';

/** Windows the engine draws pages in, inside KUZGUN's own. In the ordinary way every page has one; in the other way there is none. */
const engineWindows = (pid) =>
  Number(
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Add-Type 'using System;using System.Text;using System.Runtime.InteropServices;public class W{public delegate bool F(IntPtr h,IntPtr l);[DllImport("user32.dll")]public static extern bool EnumChildWindows(IntPtr h,F f,IntPtr l);[DllImport("user32.dll")]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);public static int Count(IntPtr p){int n=0;EnumChildWindows(p,(h,l)=>{var s=new StringBuilder(64);GetClassName(h,s,64);if(s.ToString()=="Chrome_WidgetWin_1")n++;return true;},IntPtr.Zero);return n;}}'
         [W]::Count((Get-Process -Id ${pid}).MainWindowHandle)`,
      ],
      { encoding: 'utf8' },
    ),
  );

describe('how pages are drawn', function () {
  this.timeout(180000);
  let app;
  let site;
  let reader;
  let pen;
  const row = '//section[@data-testid="settings"]//label[starts-with(normalize-space(), "Sayfa çizimi")]//select';
  const openRow = async () => {
    await app.type('#address-bar', 'kuzgun://settings');
    await app.enter();
    await app.click('//section[@data-testid="settings"]//button[normalize-space()="Performans"]');
    await app.waitFor(row);
  };
  const choose = (value) =>
    app.evaluate(`(() => { const e = document.evaluate(${JSON.stringify(row)}, document, null, 9, null).singleNodeValue;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const state = () => app.call('drawing_state');

  before(async () => {
    site = await startSite();
    app = await startStandalone(PASSWORD, { name: 'drawing', drawing: '', env: { KUZGUN_E2E_ASSISTED: join(process.env.TEMP, `kuzgun-e2e-reader-${process.pid}`), KUZGUN_E2E_PEN: join(process.env.TEMP, `kuzgun-e2e-pen-${process.pid}`) } });
    reader = join(process.env.TEMP, `kuzgun-e2e-reader-${process.pid}`);
    pen = join(process.env.TEMP, `kuzgun-e2e-pen-${process.pid}`);
    await app.restart();
  });
  after(() => {
    app?.stop();
    site?.close();
    for (const file of [reader, pen]) if (file) rmSync(file, { force: true });
  });

  it('a new computer gets the ordinary way', async () => {
    assert.deepEqual(await state(), { choice: 'compatible', optimized: false, next: false, assisted: false, pen: false });
    assert.equal(existsSync(join(app.data, 'pages.drawing')), false);
    assert.ok(engineWindows(app.pids()[0]) > 0);
  });

  it('a choice waits for the restart its own button makes, and then holds for pages too', async () => {
    await openRow();
    await choose('optimized');
    await until('kept', async () => (await state()).choice === 'optimized');
    assert.equal((await state()).optimized, false);
    await app.restart(() => app.click('//button[normalize-space()="Şimdi yeniden başlat"]'));
    assert.deepEqual(await state(), { choice: 'optimized', optimized: true, next: true, assisted: false, pen: false });
    const page = await app.open(`${site.url}second`, '127.0.0.1');
    await until('the page', async () => (await page.evaluate('document.title')) === 'İkinci Sayfa');
    assert.equal(engineWindows(app.pids()[0]), 0);
  });

  it('going back works from a run that was started by the other way', async () => {
    await openRow();
    await choose('compatible');
    await app.restart(() => app.click('//button[normalize-space()="Şimdi yeniden başlat"]'));
    assert.deepEqual(await state(), { choice: 'compatible', optimized: false, next: false, assisted: false, pen: false });
    assert.ok(engineWindows(app.pids()[0]) > 0);
  });

  it('automatic gives way to an assistive tool, and says so when one starts later', async () => {
    await app.call('drawing_choose', { choice: 'auto' });
    await app.restart();
    assert.equal((await state()).optimized, true);
    writeFileSync(reader, '1');
    await app.call('e2e_came_forward');
    await until('told', () => app.evaluate(`document.body.innerText.includes('Yardımcı araç açıldı')`), { timeout: 5000 });
    assert.deepEqual(await state(), { choice: 'auto', optimized: true, next: false, assisted: true, pen: false });
    await app.restart();
    assert.deepEqual(await state(), { choice: 'auto', optimized: false, next: false, assisted: true, pen: false });
    assert.ok(engineWindows(app.pids()[0]) > 0);
  });

  it('a pen holds “Automatic” back as well, and the row says so', async () => {
    rmSync(reader, { force: true });
    writeFileSync(pen, '1');
    await app.call('drawing_choose', { choice: 'auto' });
    await app.restart();
    assert.deepEqual(await state(), { choice: 'auto', optimized: false, next: false, assisted: false, pen: true });
    assert.ok(engineWindows(app.pids()[0]) > 0);
    await openRow();
    await until('said', () => app.evaluate(`document.body.innerText.includes('kalem var')`), { timeout: 5000 });
    rmSync(pen, { force: true });
  });

  it('a damaged file is the ordinary way', async () => {
    rmSync(reader, { force: true });
    writeFileSync(join(app.data, 'pages.drawing'), '\u0000optimized');
    await app.restart();
    assert.equal((await state()).optimized, false);
    assert.equal(readFileSync(join(app.data, 'pages.drawing'), 'utf8'), '\u0000optimized');
  });
});
