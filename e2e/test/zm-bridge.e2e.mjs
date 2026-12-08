// Faz 10 on the real app: the model hub says what this computer can carry, and a
// second device (a program that speaks the real protocol) uses the live bridge.
// Nothing is downloaded: fetching is tested in the shell against a local server.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { invoke, ROOT, session, shot, text, tool, until } from './helpers.mjs';
import { startSite } from './server.mjs';

const $ = (selector) => session.browser.$(selector);
const click = async (selector) => {
  const el = await $(selector);
  await el.waitForClickable({ timeout: 15000 });
  await el.click();
};
const press = (name) => click(`//aside//button[normalize-space()="${name}"]`);

let site;
let peer;
let heard = '';
const says = (pattern) => until(`the other device said ${pattern}`, () => pattern.test(heard), { timeout: 60000 });

describe('KUZGUN desktop — model hub and device bridge', function () {
  this.timeout(600000);

  before(async () => {
    execFileSync('cargo', ['build', '-q', '-p', 'core-vault', '--example', 'mesh_peer'], { cwd: join(ROOT, '..'), stdio: 'inherit' });
    site = await startSite();
    const { data } = await invoke('vault_snapshot');
    await invoke('local_config_set', { config: { ...data.local, ai_endpoint: site.url, ai_model: '' } });
  });
  after(() => {
    peer?.kill();
    site?.close();
  });

  it('names this computer and recommends one model', async () => {
    await tool('Yerel yardımcı');
    await press('Model merkezi');
    await until('listed', async () => /Bu bilgisayar: \d+ GB bellek[\s\S]*Qwen3 0\.6B[\s\S]*Qwen3 8B/.test(await text('[data-testid="model-hub"]')));
    assert.equal((await text('[data-testid="model-hub"]')).split('Bu bilgisayar için önerilen.').length, 2);
    await assert.rejects(invoke('hub_start', { id: 'qwen3-0.6b' }), /is not here yet/, 'nothing runs before it is fetched');
    await assert.rejects(invoke('hub_download', { id: '../evil' }), /unknown model/);
    await shot('model-merkezi');
    await click('[aria-label="Paneli kapat"]');
  });

  it('summarizes for the other device, takes its board and sends it a copy', async () => {
    await tool('Cihaz Eşitleme');
    await press('Köprü kodu oluştur');
    await $('[data-testid="mesh-link"]').waitForDisplayed({ timeout: 10000 });
    const link = (await text('[data-testid="mesh-link"]')).trim();
    assert.match(link, /^kuzgun-mesh:\/\/127\.0\.0\.1:\d+#/);

    peer = spawn(join(ROOT, '..', 'target', 'debug', 'examples', 'mesh_peer.exe'), [link]);
    peer.stdout.on('data', (chunk) => (heard += chunk.toString('utf8')));
    await says(/DONE true Yanıt: Uzun bir yazı/);
    await says(/SENT/);
    await until('the board arrived', async () => (await invoke('boards_list')).some((board) => board.name === 'Köprü panosu'));
    await $('//aside//*[normalize-space()="Diğer cihaz bağlı."]').waitForDisplayed({ timeout: 10000 });
    await $('//button[normalize-space()="KÖPRÜ AÇIK"]').waitForExist({ timeout: 5000 });
    await shot('kopru');

    await click('//aside//button[@role="switch" and ..//*[normalize-space()="Panoyu eşle"]]');
    await until('on', async () => (await invoke('mesh_status')).clip);
    await invoke('clipboard_write', { text: 'köprüden kopya' });
    await says(/CLIP köprüden kopya/);

    // The other device leaves: the bridge says so.
    await until('closed', async () => (await invoke('mesh_status')).state === 'off');
    await $('//button[normalize-space()="KÖPRÜ AÇIK"]').waitForExist({ reverse: true, timeout: 5000 });
    await click('[aria-label="Paneli kapat"]');
  });
});
