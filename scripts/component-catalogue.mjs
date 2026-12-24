// Builds the component catalogue (shared-ui/catalogue) into one HTML file that opens without a server.
// Usage: node scripts/component-catalogue.mjs <file.html>
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ui = join(dirname(fileURLToPath(import.meta.url)), '..', 'shared-ui');

/** States that need a pointer or the keyboard, also given to whatever `data-hold` names them for. */
export function held(css) {
  return css.replace(/@media\s*\(hover:\s*hover\)/g, '@media all').replace(/(?<!\\):(hover|active|focus-visible|focus)(?![\w-])/g, (_, state) => `:is(:${state},[data-hold~="${state}"] *)`);
}

export async function build(target) {
  const need = createRequire(join(ui, 'package.json'));
  const load = async (name) => import(pathToFileURL(need.resolve(name)).href);
  const [{ build: bundle }, { default: react }, { default: tailwind }] = await Promise.all([load('vite'), load('@vitejs/plugin-react'), load('@tailwindcss/vite')]);
  const out = mkdtempSync(join(tmpdir(), 'kz-catalogue-'));
  try {
    await bundle({
      configFile: false,
      root: ui,
      logLevel: 'error',
      plugins: [react(), tailwind()],
      build: { outDir: out, emptyOutDir: true, target: 'es2022', assetsInlineLimit: 100_000_000, modulePreload: false, cssCodeSplit: false, rollupOptions: { input: join(ui, 'catalogue', 'index.html'), output: { format: 'iife', codeSplitting: false } } },
    });
    const files = readdirSync(join(out, 'assets'));
    const all = (end) => files.filter((f) => f.endsWith(end)).map((f) => readFileSync(join(out, 'assets', f), 'utf8')).join('\n');
    if (!all('.css')) throw new Error('the build gave no styles');
    const html = readFileSync(join(out, 'catalogue', 'index.html'), 'utf8').replace(/<script[^>]*src=[^>]*><\/script>|<link[^>]*stylesheet[^>]*>/g, '');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, html.replace('</head>', () => `<style>${held(all('.css'))}</style></head>`).replace('</body>', () => `<script>${all('.js').replace(/<\/script/gi, '<\\/script')}</script></body>`));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('usage: node scripts/component-catalogue.mjs <file.html>');
  await build(resolve(process.argv[2]));
  console.log(resolve(process.argv[2]));
}
