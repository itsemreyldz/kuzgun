// The whole window suite, in two runs side by side: the files that share one WebDriver session, in their order, and the
// files that start copies of their own. Each run has its own folder, so neither can disturb the other's vault. What needs
// the whole desktop comes after both.
//   node scripts/suite.mjs [log folder]
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ROOT } from '../test/helpers.mjs';

/** Its list of files is replaced by ours; the rest of the settings hold for both runs. */
const settings = createRequire(import.meta.url)('../.mocharc.cjs');
const logs = process.argv[2] ?? join(ROOT, 'shots');
mkdirSync(logs, { recursive: true });
const files = readdirSync(join(ROOT, 'test')).filter((f) => f.endsWith('.e2e.mjs')).sort();
/** A file that takes neither the session nor the hooks needs nothing from the shared copy. */
const alone = files.filter((f) => {
  const text = readFileSync(join(ROOT, 'test', f), 'utf8');
  return text.includes('startStandalone') && !/\bsession\b|from '\.\/hooks\.mjs'/.test(text.replace(/\/\/.*|'[^'\n]*session[^'\n]*'/g, ''));
});
const run = (name, list, env) =>
  new Promise((done) => {
    const log = join(logs, `suite-${name}.log`);
    const out = createWriteStream(log);
    const began = Date.now();
    const child = spawn(process.execPath, [join(ROOT, 'node_modules', 'mocha', 'bin', 'mocha.js'), '--no-config', '--require', 'test/hooks.mjs', '--timeout', String(settings.timeout), ...(settings.bail ? ['--bail'] : []), '--no-color', ...list.map((f) => 'test/' + f)], { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const from of [child.stdout, child.stderr]) from.on('data', (d) => ((text += d), out.write(d)));
    child.on('close', (code) => {
      const count = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(text)?.[1] ?? 0);
      console.log(`${name}: ${count('passing')} passed, ${count('failing')} failed, exit ${code}, ${Math.round((Date.now() - began) / 1000)} s — ${log}`);
      const at = text.search(/\d+ failing/);
      if (at > 0) console.log(text.slice(at));
      done(code);
    });
  });
/** Read by the test build: why a menu went away, and who was in front. */
process.env.KUZGUN_E2E_MENU_LOG ??= join(logs, 'menus.log');
const last = files.filter((f) => readFileSync(join(ROOT, 'test', f), 'utf8').includes('Needs the desktop to itself'));
const own = alone.filter((f) => !last.includes(f));
const shared = files.filter((f) => !alone.includes(f) && !last.includes(f));
console.log(`${shared.length} files share the session, ${own.length} start their own copies: ${own.join(' ')}; then ${last.join(' ')}`);
const codes = await Promise.all([run('shared', shared, {}), run('alone', own, { KUZGUN_E2E_ALONE: '1', KUZGUN_E2E_RUN: 'run-alone' })]);
codes.push(await run('front', last, { KUZGUN_E2E_ALONE: '1', KUZGUN_E2E_RUN: 'run-alone' }));
process.exit(codes.some(Boolean) ? 1 : 0);
