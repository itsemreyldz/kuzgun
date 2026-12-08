// The commit gate: `node scripts/check.mjs && git commit …`. Window tests run separately (e2e).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const UI = join(ROOT, 'shared-ui');
const STEPS = [
  ['audit', 'node scripts/audit.mjs', ROOT],
  ['types', 'npm run typecheck', UI],
  ['interface tests', 'npm test', UI],
  ['interface build', 'npm run build', UI],
  ['Rust tests', 'cargo test --workspace --locked', ROOT],
  ['clippy', 'cargo clippy --workspace --all-targets --locked -- -D warnings', ROOT],
  ['site and script tests', 'node --test "website/test/*.test.mjs" "scripts/test/*.test.mjs"', ROOT],
];

for (const [name, command, cwd] of STEPS) {
  const run = spawnSync(command, { cwd, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = `${run.stdout}\n${run.stderr}`;
  if (run.status !== 0) {
    console.error(`FAILED: ${name}\n${out.split('\n').slice(-60).join('\n')}`);
    process.exit(1);
  }
  const counted = out.match(/Tests\s+\d+ passed[^\n]*|test result: ok\. \d+ passed|ℹ pass \d+/g);
  console.log(`ok ${name}${counted ? ` — ${counted.join(', ')}` : ''}`);
}
