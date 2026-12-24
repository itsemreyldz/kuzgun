// After a run that was cut off: which of its tabs to open again. Nothing loads before a choice.
import { useState } from 'react';
import { Button } from '../../components/ui';
import { tx } from '../../lib/lang';
import { shortUrl } from '../../lib/telemetry';
import { useUI } from '../../store';

export function RecoveryCard() {
  const restore = useUI((s) => s.restore);
  const cutOff = useUI((s) => s.cutOff);
  const looping = !!cutOff && cutOff.times > 1;
  const [out, setOut] = useState<Set<number>>(() => new Set(looping && cutOff.suspect !== null ? [cutOff.suspect] : []));
  if (!restore || !cutOff) return null;
  const chosen = restore.map((_, i) => i).filter((i) => !out.has(i));

  return (
    <section aria-label={tx('Neredeydim')} data-testid="recovery" className="kz-tray rounded-xl p-4">
      <h2 className="text-sm font-semibold">{tx('KUZGUN son kez düzgün kapanmadı')}</h2>
      <p className="mt-1 text-[13px] text-ink-dim">
        {looping
          ? tx('Üst üste {0} kez oldu. Seçtiğiniz sekmeler uyuyarak gelir; tıklamadan hiçbiri yüklenmez.', cutOff.times)
          : tx('Kaydedilen son oturumdan istediklerinizi açın. Gizli sekmeler hiçbir zaman kaydedilmez.')}
      </p>
      <ul className="mt-3 max-h-56 overflow-y-auto">
        {restore.map((t, i) => (
          <li key={i} className="border-t border-line first:border-t-0">
            <label className="flex min-h-10 cursor-pointer items-center gap-2.5 py-1 text-[13px]">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0 accent-[var(--kz-accent)]"
                checked={!out.has(i)}
                onChange={() =>
                  setOut((old) => {
                    const next = new Set(old);
                    if (!next.delete(i)) next.add(i);
                    return next;
                  })
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{t.title}</span>
                <span className="block truncate text-xs text-ink-dim">{shortUrl(t.url)}</span>
              </span>
              {i === cutOff.suspect && <span className="shrink-0 text-xs text-warn">{tx('Kapanırken öndeydi')}</span>}
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="quiet" onClick={() => useUI.getState().dismissRestore()}>
          {tx('Temiz başla')}
        </Button>
        <Button variant="primary" disabled={!chosen.length} onClick={() => useUI.getState().restoreSession(chosen)}>
          {tx('Seçilenleri aç')}
        </Button>
      </div>
    </section>
  );
}
