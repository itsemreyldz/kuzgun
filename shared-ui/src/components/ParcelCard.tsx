import { tx } from '../lib/lang';
import { useEffect, useState } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { findParcel, type Parcel } from '../lib/parcel';
import { Button } from './ui';

/** Numbers the user waved away, for this session. */
const dismissed = new Set<string>();

/**
 * Looks at the clipboard only while the start page is on screen (when it appears
 * and when the window is returned to), and only if the user switched this on.
 */
export function ParcelCard({ tabId }: { tabId: string }) {
  const on = useUI((s) => !!s.vault?.data.settings.parcel_card);
  const [parcel, setParcel] = useState<Parcel | null>(null);

  useEffect(() => {
    if (!on) {
      setParcel(null);
      return;
    }
    let alive = true;
    const look = async () => {
      const found = findParcel((await bridge.clipboardRead().catch(() => '')) ?? '');
      if (alive) setParcel(found && !dismissed.has(found.number) ? found : null);
    };
    void look();
    window.addEventListener('focus', look);
    return () => {
      alive = false;
      window.removeEventListener('focus', look);
    };
  }, [on]);

  if (!on || !parcel) return null;
  return (
    <section aria-label={tx('Kargo takibi')} className="rounded-lg border border-line-strong bg-surface p-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[13px] font-semibold">
          {tx('Kargonuz mu?')}{' '}<span className="select-text font-mono font-normal">{parcel.number}</span>
        </h2>
        <Button
          variant="quiet"
          onClick={() => {
            dismissed.add(parcel.number);
            setParcel(null);
          }}
        >
          {tx('Gizle')}
        </Button>
      </div>
      <p className="mt-1 text-xs text-ink-dim">{tx('Numara panonuzda. Takip sayfası kendiliğinden doldurmazsa yapıştırın.')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {parcel.carriers.map((c) => (
          <Button key={c.name} onClick={() => useUI.getState().navigate(tabId, c.url(parcel.number))}>
            {tx('{0} sayfasını aç', c.name)}
          </Button>
        ))}
      </div>
    </section>
  );
}
