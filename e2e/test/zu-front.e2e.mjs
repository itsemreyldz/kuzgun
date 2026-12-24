// A menu goes away when the user turns to another program. Needs the desktop to itself: any window that comes to the
// front meanwhile, the other half of the suite included, closes the menu, as it should. scripts/suite.mjs runs it last.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, sleep, until } from './helpers.mjs';
import { popupPage, startStandalone } from './standalone.mjs';

const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const PORT = 9378;
let app;

const view = async (label) => (await app.call('e2e_views')).find((v) => v.label === label);

describe('KUZGUN desktop — a menu and the rest of the desktop', function () {
  this.timeout(180000);
  // This copy runs as a user's does: nothing keeps its menus open.
  before(async () => {
    app = await startStandalone(PASSWORD, { name: 'popup-focus', port: PORT, twoRows: true, env: { KUZGUN_E2E_KEEP_MENUS: undefined } });
    await app.restart(); // from the first start, through the lock screen, to the browser
  });
  after(() => app?.stop());

  it('goes away when the user turns to another program, and the button opens it again', async () => {
    const button = '[aria-label="Diğer araçlar"]';
    const expanded = () => app.evaluate(`document.querySelector('${button}').getAttribute('aria-expanded')`);
    const inFront = async () => {
      await app.click(button);
      const page = await popupPage(PORT);
      try {
        await until('the menu is drawn and has the keyboard', () => page.evaluate("!!document.querySelector('[role=menu]') && document.hasFocus()"), { timeout: 15000 });
      } finally {
        page.close();
      }
      assert.equal(await expanded(), 'true');
    };
    await inFront();
    const program = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ROOT, 'scripts', 'fake-game.ps1')], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let output = '';
    program.stdout.on('data', (d) => (output += d));
    try {
      await until('another window on screen', () => /FOREGROUND=(True|False)/.test(output), { timeout: 20000 });
      assert.match(output, /FOREGROUND=True/, 'and in front');
      await until('the popup is gone', async () => !(await view('popup')), { timeout: 5000 });
      await until('the button knows', async () => (await expanded()) === 'false', { timeout: 5000 });
    } finally {
      program.stdin.end('quit\n');
      await new Promise((done) => (program.exitCode === null ? program.once('exit', done) : done()));
    }
    await app.call('e2e_tray', { id: 'show' });
    await sleep(600);
    await inFront();
    await app.call('popup_close');
  });
});
