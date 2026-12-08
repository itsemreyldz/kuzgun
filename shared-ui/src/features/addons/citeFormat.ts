// Formats a bibliography entry. The styles are the publishers' English forms:
// APA 7, MLA 9, IEEE and BibTeX.

import type { Source } from './types';

export const STYLES = ['APA', 'MLA', 'IEEE', 'BibTeX'] as const;
export type Style = (typeof STYLES)[number];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

interface Name {
  given: string;
  family: string;
}

/** "Ada Lovelace" and "Lovelace, Ada" are the same person; one word is a family name. */
export function parseName(full: string): Name {
  const text = full.trim().replace(/\s+/g, ' ');
  const comma = text.indexOf(',');
  if (comma >= 0) return { family: text.slice(0, comma).trim(), given: text.slice(comma + 1).trim() };
  const parts = text.split(' ');
  return { family: parts.pop() ?? '', given: parts.join(' ') };
}

const initials = (given: string) =>
  given
    .split(' ')
    .filter(Boolean)
    .map((part) => part.split('-').map((p) => `${p.charAt(0).toLocaleUpperCase('tr')}.`).join('-'))
    .join(' ');

const date = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number);
  return { year: year || 0, month: month || 0, day: day || 0 };
};

const sentence = (text: string) => (/[.?!]$/.test(text) ? text : `${text}.`);
const link = (s: Source) => (s.doi ? `https://doi.org/${s.doi}` : s.url);

function apa(s: Source): string {
  const names = s.authors.map((a) => {
    const n = parseName(a);
    return n.given ? `${n.family}, ${initials(n.given)}` : n.family;
  });
  const authors =
    names.length > 20 ? `${names.slice(0, 19).join(', ')}, … ${names[names.length - 1]}` : names.length > 1 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : (names[0] ?? '');
  const d = date(s.published);
  const when = d.year ? `(${d.year}${d.month ? `, ${MONTHS[d.month - 1]}${d.day ? ` ${d.day}` : ''}` : ''}).` : '(n.d.).';
  const head = authors ? [sentence(authors), when, sentence(s.title)] : [sentence(s.title), when];
  const where = s.journal
    ? sentence([s.journal, [s.volume, s.issue && `(${s.issue})`].filter(Boolean).join(''), s.pages].filter(Boolean).join(', '))
    : s.site && s.site !== authors
      ? sentence(s.site)
      : '';
  return [...head, where, link(s)].filter(Boolean).join(' ');
}

function mla(s: Source): string {
  const [first, second = { given: '', family: '' }] = s.authors.map(parseName);
  const inverted = first ? (first.given ? `${first.family}, ${first.given}` : first.family) : '';
  const authors = !first ? '' : s.authors.length === 1 ? inverted : s.authors.length === 2 ? `${inverted}, and ${`${second.given} ${second.family}`.trim()}` : `${inverted}, et al`;
  const d = date(s.published);
  const when = d.year ? [d.day || '', d.month ? SHORT[d.month - 1] : '', d.year].filter(Boolean).join(' ') : '';
  const accessed = date(s.accessed);
  const container = [s.journal || s.site, s.volume && `vol. ${s.volume}`, s.issue && `no. ${s.issue}`, when, s.pages && `pp. ${s.pages}`, link(s)].filter(Boolean).join(', ');
  const seen = accessed.year ? `Accessed ${accessed.day} ${SHORT[accessed.month - 1]} ${accessed.year}.` : '';
  return [authors && sentence(authors), `"${sentence(s.title)}"`, sentence(container), seen].filter(Boolean).join(' ');
}

function ieee(s: Source): string {
  const names = s.authors.map((a) => {
    const n = parseName(a);
    return n.given ? `${initials(n.given)} ${n.family}` : n.family;
  });
  const authors = names.length > 6 ? `${names[0]} et al.` : names.length > 2 ? `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}` : names.join(' and ');
  const d = date(s.published);
  const when = d.year ? (d.month ? `${SHORT[d.month - 1]}${d.day ? ` ${d.day},` : ''} ${d.year}` : String(d.year)) : '';
  const body = [s.journal || s.site, s.volume && `vol. ${s.volume}`, s.issue && `no. ${s.issue}`, s.pages && `pp. ${s.pages}`, when].filter(Boolean).join(', ');
  const accessed = date(s.accessed);
  const tail = s.doi
    ? `doi: ${s.doi}.`
    : `[Online]. Available: ${s.url}${accessed.year ? `. [Accessed: ${SHORT[accessed.month - 1]} ${accessed.day}, ${accessed.year}]` : ''}`;
  return `${authors ? `${authors}, ` : ''}"${s.title}," ${body ? `${sentence(body)} ` : ''}${tail}`;
}

const ascii = (text: string) =>
  text
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[^A-Za-z0-9]/g, '');
const tex = (text: string) => text.replace(/[\\{}]/g, '').replace(/([&%$#_])/g, '\\$1');

function bibtex(s: Source): string {
  const d = date(s.published);
  const key = [ascii(s.authors[0] ? parseName(s.authors[0]).family : s.site), d.year || '', ascii(s.title.split(/\s+/)[0] ?? '')].join('').toLowerCase() || 'kaynak';
  const fields: [string, string][] = [
    ['author', s.authors.map((a) => { const n = parseName(a); return n.given ? `${n.family}, ${n.given}` : `{${n.family}}`; }).join(' and ')],
    ['title', `{${tex(s.title)}}`],
    ['journal', tex(s.journal)],
    ['year', d.year ? String(d.year) : ''],
    ['month', d.month ? String(d.month) : ''],
    ['volume', tex(s.volume)],
    ['number', tex(s.issue)],
    ['pages', s.pages.replace(/-+/g, '--')],
    ['publisher', tex(s.publisher)],
    ['doi', s.doi],
    ['url', s.url],
    ['urldate', s.accessed],
  ];
  const body = fields.filter(([, value]) => value).map(([name, value]) => `  ${name} = {${value}}`);
  return `@${s.journal ? 'article' : 'misc'}{${key},\n${body.join(',\n')}\n}`;
}

export function format(source: Source, style: Style): string {
  return { APA: apa, MLA: mla, IEEE: ieee, BibTeX: bibtex }[style](source);
}
