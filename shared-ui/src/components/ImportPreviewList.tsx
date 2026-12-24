// What was read, folder by folder, before anything of it is in the vault.
import { useMemo, useState } from 'react';
import { tx } from '../lib/lang';
import type { ImportPreview, ImportRow } from '../lib/types';
import { Button } from './ui';

const check = 'h-4 w-4 shrink-0 accent-[var(--kz-accent)]';
/** Rows drawn per folder; the box of the folder itself still counts them all. */
const SHOWN = 200;

const why = (r: ImportRow): string => {
  if (r.fate === 'have') return tx('Zaten var: {0}', r.existing ?? r.url);
  if (r.fate === 'twice') return tx('Listede ikinci kez');
  if (r.fate === 'unusable') return tx('Web adresi değil');
  return r.url;
};

export function ImportPreviewList({ preview, busy, onCancel, onBring }: { preview: ImportPreview; busy: boolean; onCancel: () => void; onBring: (rows: number[], tabs: boolean) => void }) {
  const [out, setOut] = useState<Set<number>>(new Set());
  const [tabs, setTabs] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const folders = useMemo(() => {
    const all = new Map<string, number[]>();
    preview.rows.forEach((r, i) => all.set(r.folder, [...(all.get(r.folder) ?? []), i]));
    return [...all];
  }, [preview]);
  const count = (fate: ImportRow['fate']) => preview.rows.filter((r) => r.fate === fate).length;
  const usable = (i: number) => preview.rows[i]!.fate === 'new';
  const chosen = preview.rows.map((_, i) => i).filter((i) => usable(i) && !out.has(i));
  const already = count('have') + count('twice');

  const put = (rows: number[], on: boolean) =>
    setOut((old) => {
      const next = new Set(old);
      for (const i of rows) {
        if (on) next.delete(i);
        else next.add(i);
      }
      return next;
    });

  return (
    <div className="mt-4" data-testid="import-preview">
      <p role="status" className="text-[13px]">
        {tx('{0} yeni yer imi, {1} yinelenen, {2} aktarılamayan. Henüz hiçbir şey eklenmedi.', count('new'), already, count('unusable'))}
      </p>
      {chosen.length > preview.room && (
        <p role="alert" className="mt-1 text-xs text-warn">
          {tx('Kasada {0} yer imlik yer kaldı; fazlası eklenmez.', preview.room)}
        </p>
      )}
      <div className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-line">
        {folders.map(([folder, rows]) => {
          const fresh = rows.filter(usable);
          const on = fresh.filter((i) => !out.has(i)).length;
          const shown = open.has(folder);
          return (
            <section key={folder} aria-label={folder} className="border-t border-line first:border-t-0">
              <div className="flex min-h-10 items-center gap-2.5 px-3 text-[13px]">
                <input
                  type="checkbox"
                  className={check}
                  aria-label={tx('{0} klasörünün tamamı', folder)}
                  disabled={!fresh.length}
                  checked={fresh.length > 0 && on === fresh.length}
                  ref={(el) => {
                    if (el) el.indeterminate = on > 0 && on < fresh.length;
                  }}
                  onChange={() => put(fresh, on < fresh.length)}
                />
                <button
                  type="button"
                  aria-expanded={shown}
                  className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 text-left font-medium"
                  onClick={() =>
                    setOpen((old) => {
                      const next = new Set(old);
                      if (!next.delete(folder)) next.add(folder);
                      return next;
                    })
                  }
                >
                  <span className="min-w-0 flex-1 truncate">{folder}</span>{' '}
                  <span className="shrink-0 text-xs font-normal text-ink-dim">{tx('{0} / {1}', on, rows.length)}</span>
                </button>
              </div>
              {shown && (
                <ul className="border-t border-line bg-wash/[0.03]">
                  {rows.slice(0, SHOWN).map((i) => {
                    const r = preview.rows[i]!;
                    return (
                      <li key={i}>
                        <label className={`flex min-h-10 items-center gap-2.5 py-1 pr-3 pl-6 ${usable(i) ? 'cursor-pointer' : 'text-ink-dim'}`}>
                          <input type="checkbox" className={check} disabled={!usable(i)} checked={usable(i) && !out.has(i)} onChange={() => put([i], out.has(i))} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px]">{r.title || r.url}</span>
                            <span className="block truncate text-xs text-ink-dim">{why(r)}</span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                  {rows.length > SHOWN && <li className="px-6 py-2 text-xs text-ink-dim">{tx('ve {0} tane daha', rows.length - SHOWN)}</li>}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      {preview.tabs > 0 && (
        <label className="mt-2 flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
          <input type="checkbox" className={check} checked={tabs} onChange={() => setTabs(!tabs)} />
          {tx('Açık {0} sekmeyi de uyuyan sekme olarak ekle', preview.tabs)}
        </label>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={onCancel} data-autofocus>
          {tx('Vazgeç')}
        </Button>
        <Button variant="primary" disabled={busy || (!chosen.length && !tabs)} onClick={() => onBring(chosen, tabs)}>
          {chosen.length ? tx('{0} yer imini ekle', Math.min(chosen.length, preview.room)) : tx('İçe aktar')}
        </Button>
      </div>
    </div>
  );
}
