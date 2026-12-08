// The price radar: what this product has asked on the days you looked, and what
// that says about the discount on the page.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button } from '../../components/ui';
import { activeTab, useUI } from '../../store';
import { complain } from './AddonsDrawer';
import { keep, useAddons, useWebTab } from './state';
import type { PriceLook, Tracked, Verdict } from './types';

const money = (value: number, currency: string) => `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`.trim();
const latest = (t: Tracked) => t.seen[t.seen.length - 1]?.price ?? 0;

function verdictText(v: Verdict, currency: string): string {
  switch (v.kind) {
    case 'learning':
      return tx('Henüz {0} günlük kayıt var; indirim için en az 7 gün gerekir.', v.days);
    case 'no_claim':
      return tx('Sayfa bir indirim iddia etmiyor.');
    case 'inflated':
      return tx('Üstü çizili fiyat, {0} günlük kayıtta hiç istenmedi. En yüksek: {1}.', v.days, money(v.highest, currency));
    case 'not_lowest':
      return tx('Son 30 günde daha ucuzdu: {0}.', money(v.lowest, currency));
    case 'real':
      return tx('Kayıtlara göre gerçek bir indirim.');
  }
}

/** A line of the prices, oldest first. */
function Line({ tracked }: { tracked: Tracked }) {
  const values = tracked.seen.map((o) => o.price);
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const x = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * 200 : 100);
  const y = (v: number) => (high > low ? 44 - ((v - low) / (high - low)) * 40 : 24);
  return (
    <figure className="space-y-1">
      <svg viewBox="0 0 200 48" role="img" aria-label={tx('Fiyat çizgisi')} className="h-12 w-full text-accent">
        <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="telemetry text-ink-faint">{tx('EN DÜŞÜK {0} • EN YÜKSEK {1}', money(low, tracked.currency), money(high, tracked.currency))}</figcaption>
    </figure>
  );
}

export default function Prices() {
  const tab = useWebTab();
  const prices = useAddons((s) => s.data?.prices) ?? [];
  const [here, setHere] = useState<PriceLook | null>(null);
  const hidden = useUI((s) => activeTab(s)?.isPrivate === true);
  const id = hidden ? undefined : tab?.id;
  const url = tab?.url;

  useEffect(() => {
    setHere(null);
    if (!id) return;
    let current = true;
    void bridge.addonPriceLook(id).then((found) => {
      if (!current) return;
      setHere(found);
      if (found) void bridge.addonsGet().then(keep, complain);
    }, complain);
    return () => {
      current = false;
    };
  }, [id, url]);

  return (
    <div className="space-y-3">
      {here ? (
        <section className="space-y-2 rounded-md border border-line p-2.5" data-testid="price-here">
          <p className="text-[13px] font-medium break-words">{here.tracked.name}</p>
          <p className="font-mono text-[15px]">{money(latest(here.tracked), here.tracked.currency)}</p>
          <p role="status" className={`text-xs ${here.verdict.kind === 'inflated' || here.verdict.kind === 'not_lowest' ? 'text-warn' : 'text-ink-dim'}`}>
            {verdictText(here.verdict, here.tracked.currency)}
          </p>
          <Line tracked={here.tracked} />
        </section>
      ) : (
        <p className="text-xs text-ink-dim">{hidden ? tx('Gizli sekmede fiyat kaydedilmez.') : tx('Bu sayfa fiyatını bildiren bir ürün sayfası değil ya da geçmiş kaydı kapalı.')}</p>
      )}
      <p className="text-xs text-ink-dim">{tx('Yalnız sizin baktığınız günlerin fiyatları kayıtlıdır. Geçmişi silince bunlar da silinir.')}</p>
      {prices.length > 0 && (
        <ul aria-label={tx('İzlenen ürünler')} className="space-y-1.5 border-t border-line pt-3">
          {prices.map((t) => (
            <li key={t.url} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              <span className="font-mono">{money(latest(t), t.currency)}</span>
              <Button variant="quiet" aria-label={tx('Sil: {0}', t.name)} onClick={() => void bridge.addonPriceRemove(t.url).then(keep, complain)}>
                {tx('Sil')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
