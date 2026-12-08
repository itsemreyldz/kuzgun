// A line of quotes: in the market panel and, if wanted, under the pages.

import { lira, nameOf, percent } from './quote';
import type { Quote } from './types';

export function QuoteRow({ quotes }: { quotes: Quote[] }) {
  return (
    <ul className="flex gap-4 overflow-x-auto font-mono text-xs whitespace-nowrap">
      {quotes.map((q) => (
        <li key={`${q.asset} ${q.symbol}`}>
          <span className="text-ink-faint">{nameOf(q)}</span> {lira(q.lira)}
          {q.change !== null && <span className={q.change >= 0 ? 'text-accent' : 'text-danger-ink'}> {percent(q.change)}</span>}
        </li>
      ))}
    </ul>
  );
}
