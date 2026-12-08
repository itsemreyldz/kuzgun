// Open a CSV, JSON, Markdown or SQLite file, or take the tables of an open page:
// sort, filter, draw a column and save as CSV or JSON.

import { useState, type DragEvent } from 'react';
import { tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { stem, toBase64 } from '../../lib/files';
import { useUI } from '../../store';
import { Button, inputClass } from '../../components/ui';
import { readableTabs } from '../agent/hands';
import { jsonTable, markdownTables, MAX_SHOWN, numberColumns, numeric, parseCsv, toCsv, toJson, type Table } from './data';
import Chart from './Chart';

const MAX_TEXT_BYTES = 20 * 1024 * 1024;
const complain = (e: unknown) => {
  const err = toCmdError(e);
  useUI.getState().showToast(errorText(err.code, err.message));
};

interface Loaded {
  title: string;
  tables: Table[];
  /** A SQLite file: its table names; the one shown is fetched on demand. */
  database?: { data: string; names: string[]; total: number };
  text?: string;
}

async function read(file: File): Promise<Loaded> {
  const title = file.name;
  if (/\.(db|db3|sqlite|sqlite3)$/i.test(title)) {
    const data = await toBase64(file);
    const sheet = await bridge.studioSqlite(data, null);
    return { title, tables: [{ name: sheet.tables[0] ?? '', rows: sheet.rows }], database: { data, names: sheet.tables, total: sheet.total } };
  }
  if (file.size > MAX_TEXT_BYTES) throw new Error(tx('Dosya çok büyük (en çok 20 MB).'));
  const text = await file.text();
  if (/\.(md|markdown)$/i.test(title)) return { title, tables: markdownTables(text), text };
  if (/\.json$/i.test(title)) return { title, tables: [{ name: stem(title), rows: jsonTable(JSON.parse(text)) }] };
  return { title, tables: [{ name: stem(title), rows: parseCsv(text) }] };
}

function Grid({ rows }: { rows: string[][] }) {
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<{ column: number; down: boolean } | null>(null);
  const [head = [], ...body] = rows;
  const wanted = filter.trim().toLocaleLowerCase('tr');
  let shown = wanted ? body.filter((r) => r.some((c) => c.toLocaleLowerCase('tr').includes(wanted))) : body;
  if (sort) {
    const asNumber = numberColumns(rows).includes(sort.column);
    shown = [...shown].sort((a, b) => {
      const [x = '', y = ''] = [a[sort.column], b[sort.column]];
      const order = asNumber ? (numeric(x) ?? 0) - (numeric(y) ?? 0) : x.localeCompare(y, 'tr');
      return sort.down ? -order : order;
    });
  }
  const visible = shown.slice(0, MAX_SHOWN);
  return (
    <>
      <input aria-label={tx('Süz')} placeholder={tx('Süz')} value={filter} onChange={(e) => setFilter(e.target.value)} className={inputClass} />
      <p className="telemetry text-ink-dim">{tx('{0} satır, {1} tanesi görünüyor', shown.length, visible.length)}</p>
      <div className="max-h-[50vh] overflow-auto rounded-md border border-line">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 bg-surface">
            <tr>
              {head.map((h, i) => (
                <th key={i} scope="col" aria-sort={sort?.column === i ? (sort.down ? 'descending' : 'ascending') : 'none'} className="border-b border-line p-0 text-left">
                  <button type="button" className="w-full cursor-pointer px-2 py-1.5 text-left font-semibold" onClick={() => setSort({ column: i, down: sort?.column === i && !sort.down })}>
                    {h || '—'}
                    {sort?.column === i ? (sort.down ? ' ↓' : ' ↑') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, i) => (
              <tr key={i} className="border-b border-line align-top">
                {head.map((_, j) => (
                  <td key={j} className="max-w-80 px-2 py-1 break-words">
                    {row[j]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Chart rows={[head, ...shown]} />
    </>
  );
}

export default function DataReader() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [at, setAt] = useState(0);
  const [pages] = useState(readableTabs);

  const show = (next: Loaded) => {
    setLoaded(next);
    setAt(0);
  };
  const open = (file: File) => read(file).then(show, complain);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) void open(file);
  };

  const fromPage = async (id: string) => {
    const page = pages.find((p) => p.id === id);
    if (!page) return;
    try {
      const found = await bridge.agentPage<{ caption: string; rows: string[][] }[]>(id, 'tables', {});
      if (!found.length) useUI.getState().showToast(tx('Bu sayfada tablo yok.'));
      else show({ title: page.title, tables: found.map((t, i) => ({ name: t.caption || tx('{0}. tablo', i + 1), rows: t.rows })) });
    } catch (e) {
      complain(e);
    }
  };

  const pickTable = async (index: number) => {
    if (!loaded?.database) return setAt(index);
    const name = loaded.database.names[index]!;
    try {
      const sheet = await bridge.studioSqlite(loaded.database.data, name);
      setLoaded({ ...loaded, tables: [{ name, rows: sheet.rows }], database: { ...loaded.database, total: sheet.total } });
      setAt(index);
    } catch (e) {
      complain(e);
    }
  };

  const table = loaded ? loaded.tables[loaded.database ? 0 : at] : undefined;
  const names = loaded?.database?.names ?? loaded?.tables.map((t) => t.name) ?? [];
  const save = (kind: 'csv' | 'json') =>
    bridge.textSave(`${table!.name || stem(loaded!.title)}.${kind}`, kind === 'csv' ? toCsv(table!.rows) : toJson(table!.rows)).then((path) => {
      if (path) useUI.getState().showToast(tx('Kaydedildi: {0}', path));
    }, complain);

  return (
    <div className="space-y-2">
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={drop}
        className="block cursor-pointer rounded-md border border-dashed border-line-strong p-3 text-center text-[13px] text-ink-dim hover:bg-white/5"
      >
        {loaded ? loaded.title : tx('CSV, JSON, SQLite veya Markdown dosyası seçin veya sürükleyin')}
        <input
          type="file"
          aria-label={tx('Veri dosyası')}
          accept=".csv,.tsv,.json,.md,.markdown,.db,.db3,.sqlite,.sqlite3,.txt"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void open(file);
          }}
        />
      </label>
      {pages.length > 0 && (
        <select aria-label={tx('Açık sayfadaki tablolar')} value="" onChange={(e) => void fromPage(e.target.value)} className={inputClass}>
          <option value="">{tx('Açık sayfadaki tablolar')}</option>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      )}

      {names.length > 1 && (
        <select aria-label={tx('Tablo')} value={at} onChange={(e) => void pickTable(Number(e.target.value))} className={inputClass}>
          {names.map((name, i) => (
            <option key={i} value={i}>
              {name || tx('{0}. tablo', i + 1)}
            </option>
          ))}
        </select>
      )}
      {loaded?.database && loaded.database.total > MAX_SHOWN && <p className="text-xs text-warn">{tx('Tabloda {0} satır var; ilk {1} tanesi okundu.', loaded.database.total, MAX_SHOWN)}</p>}
      {table && table.rows.length > 0 && (
        <>
          <div className="flex gap-2">
            <Button onClick={() => void save('csv')}>{tx('CSV kaydet')}</Button>
            <Button onClick={() => void save('json')}>{tx('JSON kaydet')}</Button>
          </div>
          <Grid key={`${loaded!.title}/${at}`} rows={table.rows} />
        </>
      )}
      {loaded?.text !== undefined && <pre className="max-h-80 overflow-auto rounded-md border border-line p-3 text-xs whitespace-pre-wrap">{loaded.text}</pre>}
    </div>
  );
}
