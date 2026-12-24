// PRIVACY.md and TERMS.md, and their English translations, as pages of the site, so the site and the repository can never
// say different things. Written together with the other pages:  node website/tools/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { frame } from './frame.mjs';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_FILES = 'https://github.com/itsemreyldz/kuzgun/blob/main/';

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text) {
  const link = (label, url) => `<a href="${/^https?:/.test(url) ? url : REPO_FILES + url.replace(/^(\.\.\/)+/, '')}">${label}</a>`;
  return escape(text)
    .replace(/&lt;(https:\/\/[^\s&]+)&gt;/g, (_, url) => link(url, url))
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => link(label, url))
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

/** The small Markdown subset the two documents use. */
export function render(markdown) {
  const blocks = markdown.replace(/\r\n/g, '\n').trim().split(/\n{2,}/);
  return blocks
    .map((block) => {
      const heading = /^(#{1,3}) (.*)$/.exec(block);
      if (heading) return `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`;
      const lines = block.split('\n');
      if (lines[0].startsWith('|')) {
        const row = (line, tag) => `<tr>${line.split('|').slice(1, -1).map((c) => `<${tag}>${inline(c.trim())}</${tag}>`).join('')}</tr>`;
        return `<div class="scroll" tabindex="0" role="region" aria-label="${escape(lines[0].split('|')[1].trim())}"><table>\n<thead>${row(lines[0], 'th')}</thead>\n<tbody>\n${lines.slice(2).map((l) => row(l, 'td')).join('\n')}\n</tbody>\n</table></div>`;
      }
      if (lines[0].startsWith('* ')) {
        const items = block.slice(2).split(/\n\* /).map((item) => `<li>${inline(item.replace(/\n\s+/g, ' '))}</li>`);
        return `<ul>\n${items.join('\n')}\n</ul>`;
      }
      return `<p>${inline(lines.join(' '))}</p>`;
    })
    .join('\n');
}

const DOCUMENTS = [
  ['privacy.html', 'tr', 'PRIVACY.md', 'Gizlilik Politikası', 'KUZGUN hangi veriyi saklar ve hangi bağlantıları kurar.'],
  ['terms.html', 'tr', 'TERMS.md', 'Kullanım Şartları', 'KUZGUN lisansı ve araçların yasal kullanım sorumluluğu.'],
  ['privacy.html', 'en', 'docs/legal/PRIVACY.en.md', 'Privacy Policy', 'What KUZGUN stores and which connections it makes.'],
  ['terms.html', 'en', 'docs/legal/TERMS.en.md', 'Terms of Use', 'The KUZGUN license and your responsibility when using its tools.'],
];

export function legal() {
  return Object.fromEntries(
    DOCUMENTS.map(([page, lang, source, title, description]) => [
      `${lang === 'tr' ? '' : `${lang}/`}${page}`,
      frame({ lang, page, title: `${title} — KUZGUN`, description, kind: 'document', body: render(readFileSync(join(site, '..', source), 'utf8')) }),
    ]),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, html] of Object.entries(legal())) writeFileSync(join(site, name), html);
}
