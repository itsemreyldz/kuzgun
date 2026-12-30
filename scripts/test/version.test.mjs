// One version, everywhere it is written. An installer that names another one than the program is a wrong promise.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { notesProblems } from '../release.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));
const { version, bundle } = json('desktop-client/src-tauri/tauri.conf.json');
const plain = version.split('-')[0];

/** Windows Installer knows numbers only: the fourth one tells the pre-releases of a version apart. */
export function msiVersion(v) {
  const [numbers, stage] = v.split('-');
  if (!stage) return numbers;
  const [name, count] = stage.split('.');
  return `${numbers}.${{ alpha: 0, beta: 100, rc: 200 }[name] + Number(count)}`;
}

test('every package carries the same version', () => {
  assert.match(read('Cargo.toml'), new RegExp(`^version = "${version}"$`, 'm'));
  assert.ok(read('desktop-client/src-tauri/Cargo.toml').includes(`core-vault = { version = "${version}"`));
  for (const dir of ['desktop-client', 'shared-ui', 'e2e']) {
    assert.equal(json(`${dir}/package.json`).version, version, dir);
    const lock = json(`${dir}/package-lock.json`);
    assert.deepEqual([lock.version, lock.packages[''].version], [version, version], dir);
  }
  assert.ok(read('ios-client/project.yml').includes(`MARKETING_VERSION: "${plain}"`));
});

test('the MSI has the number that belongs to it and says the real version', () => {
  assert.equal(msiVersion('3.0.0-beta.2'), '3.0.0.102');
  assert.equal(bundle.windows.wix.version ?? plain, msiVersion(version));
  const texts = read('desktop-client/src-tauri/installer/msi/tr-TR.wxl').replaceAll('\r\n', '\n');
  assert.ok(texts.includes(`Sürüm ${version}${version.includes('-') ? ' · ön sürüm' : ''}\n`));
});

test('the setup has the same texts in all six languages', () => {
  const { languages, customLanguageFiles } = bundle.windows.nsis;
  const keys = (name) => [...new Set([...read(`desktop-client/src-tauri/${customLanguageFiles[name]}`).matchAll(/LangString (\w+) /g)].map((m) => m[1]))].sort();
  assert.equal(languages.length, 6);
  for (const name of languages) assert.deepEqual(keys(name), keys('Turkish'), name);
  const hooks = read('desktop-client/src-tauri/installer/nsis/hooks.nsh');
  for (const [, key] of hooks.matchAll(/\$\((kz\w+)\)/g)) assert.ok(keys('Turkish').includes(key), key);
});

test('an update never waits for an answer about the language', () => {
  const hooks = read('desktop-client/src-tauri/installer/nsis/hooks.nsh');
  const ask = /!macro MUI_LANGDLL_DISPLAY([\s\S]*?)!macroend/.exec(hooks)[1];
  // Asked only where neither a remembered language nor a quiet run decides.
  assert.ok(ask.indexOf('$PassiveMode = 1') < ask.lastIndexOf('${Else}'));
  assert.ok(ask.indexOf('LangDLL::LangDialog') > ask.lastIndexOf('${Else}'));
});

test('taking KUZGUN off with its data also takes back what was offered to Windows', () => {
  const hook = /!macro NSIS_HOOK_POSTUNINSTALL([\s\S]*?)!macroend/.exec(readFileSync(new URL('../../desktop-client/src-tauri/installer/nsis/hooks.nsh', import.meta.url), 'utf8'))[1];
  // The template erases the data in the user's context and leaves the script there; the offers were written for the machine.
  const machine = hook.indexOf('!insertmacro SetContext');
  const user = hook.indexOf('SetShellVarContext current');
  assert.ok(machine >= 0 && machine < hook.indexOf('DeleteReg'));
  assert.ok(user > hook.lastIndexOf('DeleteReg') && user < hook.indexOf('FileExists'));
});

test('the notes of this version are ready, and short enough for the program to show whole', () => {
  assert.deepEqual(notesProblems(read(`releases/${version}.md`).replaceAll('\r\n', '\n')), []);
});
