// Rotating snapshots and the one-file move, in the real window with real files.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invoke, session, until } from './helpers.mjs';
import { APP, PICK_DIR, restart, startApp, unlock } from './hooks.mjs';

// The password the first-run test chose.
const PASSWORD = 'Zq7!mTr-4Vx#Lw9pRb2';
const VAULT = join(APP, '..', 'KuzgunData', 'vault');
const SLOTS = ['vault_slot_a.bin', 'vault_slot_b.bin'].map((name) => join(VAULT, name));
const PACKAGE = join(PICK_DIR, 'KUZGUN.kuzgun-vault');

const $ = (selector) => session.browser.$(selector);
const press = async (selector) => {
  const element = await $(selector);
  await element.waitForClickable({ timeout: 30000 });
  await element.click();
};
const snapshots = () => readdirSync(join(VAULT, 'backups'));
const titles = async () => (await invoke('vault_snapshot')).data.bookmarks.map((b) => b.title);

describe('KUZGUN desktop — snapshots and moving the vault', function () {
  after(() => rmSync(join(PICK_DIR, 'pick.txt'), { force: true }));

  it('rebuilds the vault from a snapshot when neither copy can be read', async () => {
    await invoke('vault_add_bookmark', { title: 'Taşınan Yer İmi', url: 'https://tasinan.example/', folder: '' });
    // Clearing the history drops the older snapshots and keeps one of what is there now.
    await invoke('history_clear');
    assert.equal(snapshots().length, 1);

    await press('[aria-label="Kasayı kilitle"]');
    for (const slot of SLOTS) writeFileSync(slot, 'bozuk');
    await unlock(PASSWORD);
    await press('[aria-label="Yeni sekme"]:not([role="tab"])');
    await $('//p[@role="status" and contains(., "tarihli yedekten açıldı")]').waitForDisplayed({ timeout: 15000 });
    assert.ok((await titles()).includes('Taşınan Yer İmi'));
    for (const slot of SLOTS) assert.ok(statSync(slot).size > 100, 'both copies are whole again');
  });

  it('moves everything to a computer without a vault in one file', async () => {
    rmSync(PACKAGE, { force: true });
    await invoke('recovery_save', { password: PASSWORD });
    await until('the file is written', () => existsSync(PACKAGE), { timeout: 30000 });
    assert.ok(!readFileSync(PACKAGE, 'latin1').includes('tasinan.example'), 'the file is encrypted');

    await session.browser.deleteSession();
    const away = `${VAULT}.away`;
    await until('the vault folder is free', () => {
      try {
        renameSync(VAULT, away);
        return true;
      } catch {
        return false;
      }
    }, { timeout: 20000, interval: 500 });
    try {
      writeFileSync(join(PICK_DIR, 'pick.txt'), PACKAGE);
      await startApp();
      await press('button=Kurtarma paketinden geri yükle');
      await (await $('//label[normalize-space()="Paket parolası"]/../input')).setValue(PASSWORD);
      await press('button=Kasayı geri yükle');
      await $('[data-testid="browser"]').waitForDisplayed({ timeout: 120000 });
      assert.ok((await titles()).includes('Taşınan Yer İmi'));
    } finally {
      // Put the suite's own vault back whatever happened.
      await press('[aria-label="Kasayı kilitle"]');
      rmSync(VAULT, { recursive: true, force: true });
      renameSync(away, VAULT);
    }
    await restart(PASSWORD);
  });
});
