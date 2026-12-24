// The first run, seen from the outside: it follows Windows, wears each choice at once, and a run that
// was left half way goes on without a second vault.
import assert from 'node:assert/strict';
import { until } from './helpers.mjs';
import { startStandalone } from './standalone.mjs';

const PASSWORD = 'Synthetic-First!7402';

describe('KUZGUN desktop — the first run', function () {
  this.timeout(180000);
  let app;
  const seen = {};

  before(async () => {
    app = await startStandalone(PASSWORD, {
      name: 'first',
      port: 0,
      beforeCreate: async (shell) => {
        await shell.waitFor('#ob-h0');
        const picture = () => shell.evaluate(`getComputedStyle(document.querySelector('[data-testid=backdrop] > div')).backgroundImage`);
        const side = (value) => shell.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
        await side('light');
        await until('daylight', () => shell.evaluate(`document.documentElement.dataset.mode === 'light'`));
        seen.day = await picture();
        await side('dark');
        await until('dusk', async () => (await picture()) !== seen.day);
        seen.mode = await shell.evaluate('document.documentElement.dataset.mode');
        seen.text = await shell.evaluate('document.body.innerText');
        // By keyboard alone: the button that was pressed keeps the focus.
        await shell.click('main footer button:last-child');
        await shell.click('main footer button:last-child');
        await shell.waitFor('[data-testid=small-browser]');
        await shell.click('//label[normalize-space()="Üstte yatay"]');
        seen.rows = await shell.evaluate(`document.querySelector('[data-testid=small-browser]').dataset.layout`);
        await shell.click('//label[normalize-space()="Tek satır"]');
        seen.layout = await shell.evaluate(`document.querySelector('[data-testid=small-browser]').dataset.layout`);
        await shell.click('//label[normalize-space()="Lykia kıyısı"]');
        seen.small = await shell.evaluate(`!!document.querySelector('[data-testid=small-browser] [data-testid=backdrop]')`);
        await shell.click('main footer button:last-child');
        await shell.waitFor('[data-testid=no-recovery]');
        await shell.type('main form input', PASSWORD);
        await shell.type('//label[normalize-space()="Parolayı doğrulayın"]/../input', PASSWORD);
        await shell.click('[data-testid=no-recovery]');
        await shell.click('//button[normalize-space()="Kasayı oluştur"]');
        await shell.waitFor('//button[normalize-space()="KUZGUN’u başlat"]', 60000);
        seen.skip = await shell.evaluate('document.body.innerText.includes("Bu adımı geçebilirsiniz")');
        await shell.click('//button[normalize-space()="KUZGUN’u başlat"]');
        await shell.waitFor('#address-bar');
      },
    });
  });
  after(() => app?.stop());

  it('follows Windows from the first picture on, and promises nothing it cannot keep', () => {
    assert.equal(seen.mode, 'dark');
    assert.match(seen.text, /Lykia’ya hoş geldiniz/);
    assert.doesNotMatch(seen.text, /\d+\.\d+\.\d+/, 'the version belongs to the technical details');
    assert.doesNotMatch(seen.text, /görünmez|anonim|iz bırakma/i);
  });

  it('shows a choice in the small browser, and the real one opens with it', async () => {
    assert.deepEqual([seen.rows, seen.layout, seen.small, seen.skip], ['top', 'one', true, true]);
    const vault = await app.call('vault_snapshot');
    assert.deepEqual([vault.data.settings.compact_bar, vault.data.settings.show_status_bar, vault.data.theme.wallpaper.id, vault.data.whats_new], [true, false, 'lykia', false]);
  });

  it('tells someone who comes from 2.x once what is new, and changes nothing until asked', async () => {
    await app.call('e2e_from_two');
    await app.restart();
    await app.waitFor('[data-testid=whats-new]');
    const before = (await app.call('vault_snapshot')).data.theme;
    await app.click('//*[@data-testid="whats-new"]//button[normalize-space()="Kapat"]');
    await app.restart();
    await app.waitFor('#address-bar');
    assert.equal(await app.evaluate(`!!document.querySelector('[data-testid=whats-new]')`), false);
    assert.deepEqual((await app.call('vault_snapshot')).data.theme, before);
  });

  it('does not begin again after it was cut off', async () => {
    await app.restart(undefined, { crash: true });
    await app.waitFor('#address-bar');
    assert.equal(await app.evaluate(`!!document.querySelector('#ob-h0')`), false);
  });
});
