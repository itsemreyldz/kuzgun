// Bars for one numeric column, labelled by the first other column.

import { useState } from 'react';
import { tx } from '../../lib/lang';
import { inputClass } from '../../components/ui';
import { numberColumns, numeric } from './data';

const MAX_BARS = 40;

export default function Chart({ rows }: { rows: string[][] }) {
  const columns = numberColumns(rows);
  const [column, setColumn] = useState(-1);
  const [head = [], ...body] = rows;
  if (!columns.length) return null;
  const label = head.findIndex((_, i) => !columns.includes(i));
  const bars = body.slice(0, MAX_BARS).map((r, i) => ({ name: label >= 0 ? (r[label] ?? '') : String(i + 1), value: numeric(r[column] ?? '') ?? 0 }));
  const top = Math.max(1e-9, ...bars.map((b) => Math.abs(b.value)));
  return (
    <div className="space-y-1">
      <select aria-label={tx('Grafik sütunu')} value={column} onChange={(e) => setColumn(Number(e.target.value))} className={inputClass}>
        <option value={-1}>{tx('Grafik yok')}</option>
        {columns.map((i) => (
          <option key={i} value={i}>
            {tx('Grafik: {0}', head[i] || String(i + 1))}
          </option>
        ))}
      </select>
      {columns.includes(column) && (
        <ul data-testid="chart" aria-label={tx('Grafik: {0}', head[column] || String(column + 1))} className="space-y-0.5 text-xs">
          {bars.map((b, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="w-32 shrink-0 truncate text-ink-dim">{b.name}</span>
              <span className="h-3 flex-1">
                <span className={`block h-full rounded-sm ${b.value < 0 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${(Math.abs(b.value) / top) * 100}%` }} />
              </span>
              <span className="w-24 shrink-0 text-right font-mono">{b.value.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
