// Tables out of CSV, JSON and Markdown, and back into CSV or JSON.
// A table is its header row followed by its rows, all text.

export interface Table {
  name: string;
  rows: string[][];
}

export const MAX_SHOWN = 500;
const MAX_COLUMNS = 100;

/** The separator the first line uses most: comma, semicolon or tab. */
export function separator(text: string): string {
  const first = text.slice(0, text.indexOf('\n') >>> 0).replace(/"[^"]*"/g, '');
  return [',', ';', '\t'].reduce((best, s) => (first.split(s).length > first.split(best).length ? s : best), ',');
}

export function parseCsv(text: string, by = separator(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^﻿/, '');
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') cell += source[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === by) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && source[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.length > 1 || r[0] !== '').map((r) => r.slice(0, MAX_COLUMNS));
}

const written = (value: unknown) => (value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));

/** A list of objects becomes columns; anything else, names beside values. */
export function jsonTable(value: unknown): string[][] {
  if (Array.isArray(value)) {
    const objects = value.every((v) => v !== null && typeof v === 'object' && !Array.isArray(v));
    if (!objects) return [['#', 'value'], ...value.map((v, i) => [String(i), written(v)])];
    const columns = [...new Set(value.flatMap((v) => Object.keys(v as object)))].slice(0, MAX_COLUMNS);
    return [columns, ...value.map((v) => columns.map((c) => written((v as Record<string, unknown>)[c])))];
  }
  if (value !== null && typeof value === 'object') {
    // `{ "items": [...] }`: the list inside is what was meant.
    const lists = Object.values(value).filter(Array.isArray);
    if (lists.length === 1 && lists[0]!.length) return jsonTable(lists[0]);
    return [['key', 'value'], ...Object.entries(value).map(([k, v]) => [k, written(v)])];
  }
  return [['value'], [written(value)]];
}

/** The pipe tables of a Markdown text, each named after the heading above it. */
export function markdownTables(text: string): Table[] {
  const tables: Table[] = [];
  const lines = text.split(/\r?\n/);
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      .split(/(?<!\\)\|/)
      .map((c) => c.replace(/\\\|/g, '|').trim());
  let heading = '';
  for (let i = 0; i < lines.length; i++) {
    const title = /^#{1,6}\s+(.*)/.exec(lines[i]!);
    if (title) heading = title[1]!.trim();
    if (!lines[i]!.includes('|') || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '')) continue;
    const rows = [cells(lines[i]!)];
    for (i += 2; i < lines.length && lines[i]!.includes('|'); i++) rows.push(cells(lines[i]!));
    i--;
    tables.push({ name: heading, rows });
  }
  return tables;
}

/** `1.299,90 TL`, `1,299.90`, `%12` and plain numbers; nothing for words. */
export function numeric(text: string): number | null {
  let s = text.trim().replace(/^[%$€£₺]\s*|\s*(%|TL|TRY|USD|EUR|[$€£₺])$/gi, '');
  if (!/^-?\d[\d.,\s]*$/.test(s)) return null;
  s = s.replace(/\s/g, '');
  const comma = s.lastIndexOf(',');
  const dot = s.lastIndexOf('.');
  if (comma > dot) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Columns whose filled cells are all numbers. */
export function numberColumns(rows: string[][]): number[] {
  const [head = [], ...body] = rows;
  return head.map((_, i) => i).filter((i) => body.some((r) => r[i]) && body.every((r) => !r[i] || numeric(r[i]!) !== null));
}

export function toCsv(rows: string[][]): string {
  const safe = (cell: string) => {
    // A spreadsheet would run a cell that starts like a formula.
    const text = /^[=+\-@\t\r]/.test(cell) && numeric(cell) === null ? `'${cell}` : cell;
    return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((r) => r.map(safe).join(',')).join('\r\n');
}

export function toJson(rows: string[][]): string {
  const [head = [], ...body] = rows;
  return JSON.stringify(body.map((r) => Object.fromEntries(head.map((h, i) => [h || `column ${i + 1}`, r[i] ?? '']))), null, 2);
}
