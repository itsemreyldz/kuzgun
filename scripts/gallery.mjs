// Builds the offline gallery of a candidate: node scripts/gallery.mjs <output folder>
// The folder holds the numbered evidence (01-before … 11-reports); this writes index.html beside them.
// Nothing is fetched and nothing is assumed: a picture that is not there is shown as missing.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOOKS = { light: '04-after-light', dark: '05-after-dark' };
const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => escape(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

/** "07-öneriler.png" is the screen "öneriler": numbers moved between candidates, names did not. */
export const screenName = (file) => file.normalize('NFC').replace(/^\d+-/, '').replace(/\.png$/, '');

/** One row for every screen known before or after, in each look, with what is missing left empty. */
export function pairScreens(before, after) {
  const rows = [];
  for (const look of ['light', 'dark']) {
    const old = new Map(before[look].map((f) => [screenName(f), f]));
    const now = new Map(after[look].map((f) => [screenName(f), f]));
    const other = after[look === 'light' ? 'dark' : 'light'].map(screenName);
    for (const name of new Set([...now.keys(), ...old.keys(), ...other])) rows.push({ look, name, before: old.get(name) ?? null, after: now.get(name) ?? null });
  }
  return rows;
}

/** The part of Markdown our reports use: headings, tables, lists, paragraphs. */
export function markdown(text) {
  const out = [];
  let list = null;
  let table = null;
  const flush = () => {
    if (list) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`);
    if (table) {
      const cells = (line, tag) => `<tr>${line.split('|').slice(1, -1).map((c) => `<${tag}>${inline(c.trim())}</${tag}>`).join('')}</tr>`;
      out.push(`<div class="scroll" tabindex="0"><table><thead>${cells(table[0], 'th')}</thead><tbody>${table.slice(2).map((l) => cells(l, 'td')).join('')}</tbody></table></div>`);
    }
    list = table = null;
  };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const heading = /^(#{1,4}) (.*)$/.exec(line);
    if (line.startsWith('|')) {
      if (!table) flush();
      (table ??= []).push(line);
    } else if (/^[-*] /.test(line)) {
      if (!list) flush();
      (list ??= []).push(line.slice(2));
    } else if (list && /^\s+\S/.test(line)) list[list.length - 1] += ` ${line.trim()}`;
    else {
      flush();
      if (heading) out.push(`<h${heading[1].length + 1}>${inline(heading[2])}</h${heading[1].length + 1}>`);
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
  }
  flush();
  return out.join('\n');
}

const listing = (dir, ending) => (existsSync(dir) ? readdirSync(dir).filter((f) => ending.test(f)).sort((a, b) => a.localeCompare(b, 'tr', { numeric: true })) : []);

/** Folders of pictures that are looked at side by side rather than against an older one. */
const SHELVES = { first: '12-directive2/first', variants: '12-directive2/variants', atmosphere: '12-directive2/atmosphere', updates: '12-directive2/updates' };
const lookOf = (name) => (/(^|[ /-])(light|açık)([ /-]|$)/.test(name) ? 'light' : /(^|[ /-])(dark|koyu)([ /-]|$)/.test(name) ? 'dark' : '');

/** The acceptance table: one object for every row, by the names in its first line. */
export function acceptance(csv) {
  const [head, ...lines] = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/).filter(Boolean).map((l) => l.split(';'));
  return head ? { head, rows: lines } : null;
}

export function build(root) {
  const at = (...parts) => join(root, ...parts);
  const text = (...parts) => (existsSync(at(...parts)) ? readFileSync(at(...parts), 'utf8') : '');
  const about = JSON.parse(text('gallery.json') || '{}');
  const screens = pairScreens(
    { light: listing(at('01-before', 'light'), /\.png$/), dark: listing(at('01-before', 'dark'), /\.png$/) },
    { light: listing(at(LOOKS.light), /\.png$/), dark: listing(at(LOOKS.dark), /\.png$/) },
  ).map((s) => ({ ...s, before: s.before && `01-before/${s.look}/${s.before}`, after: s.after && `${LOOKS[s.look]}/${s.after}` }));
  const setup = JSON.parse(text('07-interactions', 'kurulum', 'manifest.json') || '[]');
  const pictures = (dir) => listing(at(dir), /\.(png|svg)$/).map((f) => ({ src: `${dir}/${f}`, name: f.replace(/\.\w+$/, '').replace(/-/g, ' ') }));
  const data = {
    about,
    screens,
    setup: setup.map((s) => ({ ...s, missing: !!s.file && !existsSync(at('07-interactions', 'kurulum', s.file)), src: s.file && `07-interactions/kurulum/${s.file}` })),
    brand: pictures('02-brand'),
    themes: pictures('06-themes'),
    motion: listing(at('07-interactions'), /\.(webm|mp4|gif|png)$/).map((f) => ({ src: `07-interactions/${f}`, name: f.replace(/\.\w+$/, '').replace(/-/g, ' '), film: /\.(webm|mp4)$/.test(f) })),
    studies: pictures('08-comparisons'),
    shelves: Object.fromEntries(Object.entries(SHELVES).map(([id, dir]) => [id, ['', '/light', '/dark'].flatMap((sub) => pictures(dir + sub)).map((p) => ({ ...p, look: lookOf(p.src.slice(dir.length, -4)) }))])),
    acceptance: acceptance(text('11-reports', 'KABUL.csv')),
  };
  const reports = { performance: '09-performance', scope: '11-reports' };
  const documents = Object.fromEntries(Object.entries(reports).map(([k, dir]) => [k, listing(at(dir), /\.md$/).map((f) => ({ name: f, html: markdown(text(dir, f)) }))]));
  const packages = markdown(text('10-release', 'PAKETLER.md'));
  const page = readFileSync(join(HERE, 'gallery', 'page.html'), 'utf8');
  const documentHtml = (list) => list.map((d) => `<article class="report">${d.html}</article>`).join('\n') || '<p class="gap">Bu bölüm için kayıt yok.</p>';
  const fill = {
    DATA: JSON.stringify(data).replace(/</g, '\\u003c'),
    PERFORMANCE: documentHtml(documents.performance),
    SCOPE: documentHtml(documents.scope),
    PACKAGES: packages || '<p class="gap">Paket kaydı yok.</p>',
  };
  return { html: page.replace(/\{\{(\w+)\}\}/g, (_, key) => fill[key]), data };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2];
  if (!root || !existsSync(root)) throw new Error('usage: node scripts/gallery.mjs <output folder>');
  const { html, data } = build(root);
  writeFileSync(join(root, 'index.html'), html);
  const gone = data.screens.filter((s) => !s.after);
  console.log(`${data.screens.length} screens (${gone.length} without a new picture), ${data.setup.length} setup, ${data.themes.length} themes, ${data.motion.length} motion`);
  for (const s of gone) console.log(`  missing: ${s.look} ${s.name}`);
}
