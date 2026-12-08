// Rebuild store/index.json from the packages next to it: sizes and SHA-256 sums.
// Run after adding or changing a package: node scripts/store-index.mjs
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const store = join(dirname(fileURLToPath(import.meta.url)), '..', 'store');
const packages = readdirSync(store)
  .filter((name) => name.endsWith('.json') && name !== 'index.json')
  .sort()
  .map((file) => {
    const bytes = readFileSync(join(store, file));
    const { id, name, version, author, description, kind } = JSON.parse(bytes);
    return { id, name, version, author, description, kind, file, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
  });
writeFileSync(join(store, 'index.json'), `${JSON.stringify({ packages }, null, 2)}\n`);
console.log(`${packages.length} package(s) listed`);
