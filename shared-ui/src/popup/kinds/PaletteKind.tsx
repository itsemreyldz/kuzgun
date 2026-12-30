import { handMoved } from '../../lib/useMenuKeys';
import { SearchIcon } from '../../components/icons';
// The command palette, drawn in the popup window: search over rows it was given, report the one chosen.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { tx } from '../../lib/lang';
import { EXAMPLE, firstChoice, searchPalette, type PaletteRow } from '../../lib/palette';
import { Kbd } from '../../components/ui';

export default function PaletteKind({ rows, onChoose }: { rows: PaletteRow[]; onChoose: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [chosen, setIndex] = useState<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const results = useMemo(() => searchPalette(rows, query), [rows, query]);
  const index = chosen ?? firstChoice(results);

  useEffect(() => {
    list.current?.querySelector(`#palette-${index}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [index]);

  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') setIndex((index + 1) % Math.max(1, results.length));
    else if (e.key === 'ArrowUp') setIndex((Math.max(index, 0) - 1 + results.length) % Math.max(1, results.length));
    else if (e.key === 'Enter') {
      const item = results[index];
      if (item) onChoose(item.id);
    } else return;
    e.preventDefault();
  };

  return (
    // A fixed height: the window does not jump as the results change.
    <div className="glass kz-palette kz-pop relative flex h-[440px] w-full flex-col overflow-hidden rounded-lg">
      <SearchIcon width={18} height={18} aria-hidden="true" className="kz-query-icon" />
      <input
        autoFocus
        role="combobox"
        aria-label={tx('Sekme, yer imi, geçmiş veya komut ara')}
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={results[index] ? `palette-${index}` : undefined}
        placeholder={tx('Sekme, yer imi, geçmiş veya komut ara…')}
        value={query}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(null);
        }}
        onKeyDown={onKey}
        className="h-12 shrink-0 border-b border-line bg-transparent pr-4 pl-11 text-sm outline-none placeholder:text-ink-faint"
      />
      <ul ref={list} id="palette-list" role="listbox" aria-label={tx('Sonuçlar')} className="min-h-0 flex-1 overflow-y-auto p-1">
        {results.length === 0 && <li className="px-3 py-6 text-center text-xs text-ink-dim"><p>{tx('Eşleşen sonuç yok.')}</p><p className="mt-1">{tx(EXAMPLE)}</p></li>}
        {results.map((item, i) => (
          <li key={item.id} role="presentation">
            {item.group !== results[i - 1]?.group && (
              <p className="telemetry px-2.5 pb-1 pt-2 text-ink-faint" aria-hidden="true">
                {tx(item.group)}
              </p>
            )}
            <div
              id={`palette-${i}`}
              role="option"
              aria-selected={i === index}
              onClick={() => onChoose(item.id)}
              onMouseMove={(e) => index !== i && handMoved(e) && setIndex(i)}
              className={`flex min-h-8 cursor-pointer items-center gap-3 rounded-md px-2.5 text-[13px] ${i === index ? 'bg-wash/[0.09]' : ''}`}
            >
              <span className="min-w-0 truncate">{item.title}</span>
              <span className="min-w-0 flex-1 truncate text-right text-xs text-ink-faint">{item.detail}</span>
              {item.keys && <Kbd>{item.keys}</Kbd>}
            </div>
          </li>
        ))}
      </ul>
      <p className="flex shrink-0 gap-3 border-t border-line px-3 py-1.5 text-[11px] text-ink-faint">
        <span>
          <Kbd>↑↓</Kbd> {tx('gez')}
        </span>
        <span>
          <Kbd>{tx('Enter')}</Kbd> {tx('çalıştır')}
        </span>
        <span>
          <Kbd>{tx('Esc')}</Kbd> {tx('kapat')}
        </span>
      </p>
    </div>
  );
}
