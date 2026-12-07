// Renders PRIVACY.md and TERMS.md into privacy.html and terms.html, so the site
// and the repository can never say different things. The output is committed;
// hosting needs no build step.  Usage: node website/tools/build-legal.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_FILES = 'https://github.com/itsemreyldz/kuzgun/blob/main/';

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(text) {
  const link = (label, url) => `<a href="${/^https?:/.test(url) ? url : REPO_FILES + url}">${label}</a>`;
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
        return `<div class="table-scroll" tabindex="0"><table>\n<thead>${row(lines[0], 'th')}</thead>\n<tbody>\n${lines.slice(2).map((l) => row(l, 'td')).join('\n')}\n</tbody>\n</table></div>`;
      }
      if (lines[0].startsWith('* ')) {
        const items = block.slice(2).split(/\n\* /).map((item) => `<li>${inline(item.replace(/\n\s+/g, ' '))}</li>`);
        return `<ul>\n${items.join('\n')}\n</ul>`;
      }
      return `<p>${inline(lines.join(' '))}</p>`;
    })
    .join('\n');
}

function page(title, description, markdown) {
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${title} — KUZGUN</title>
<meta name="description" content="${description}">
<link rel="icon" href="assets/kuzgun-icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/style.css">
</head>
<body>
<a class="skip" href="#content">İçeriğe geç</a>
<header class="top">
<a class="brand" href="index.html"><img src="assets/kuzgun-icon.svg" alt="" width="24" height="24">KUZGUN</a>
<nav aria-label="Site"><a href="index.html#indir">İndir</a><a href="privacy.html">Gizlilik</a><a href="terms.html">Şartlar</a></nav>
</header>
<main id="content" class="document">
${render(markdown)}
</main>
<footer><a href="index.html">Ana sayfa</a> • <a href="https://github.com/itsemreyldz/kuzgun">Kaynak kodu</a></footer>
</body>
</html>
`;
}

export function build() {
  const source = (name) => readFileSync(join(site, '..', name), 'utf8');
  return {
    'privacy.html': page('Gizlilik Politikası', 'KUZGUN hangi veriyi saklar ve hangi bağlantıları kurar.', source('PRIVACY.md')),
    'terms.html': page('Kullanım Şartları', 'KUZGUN lisansı ve araçların yasal kullanım sorumluluğu.', source('TERMS.md')),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [name, html] of Object.entries(build())) writeFileSync(join(site, name), html);
}
