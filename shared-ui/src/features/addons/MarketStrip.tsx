// The strip under the pages. It asks again every five minutes, only while it is
// shown and the window can be seen.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { QuoteRow } from './QuoteRow';
import { openAddon } from './state';
import type { Quote } from './types';

const EVERY_MS = 5 * 60_000;

export default function MarketStrip() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  useEffect(() => {
    let asked = 0;
    let current = true;
    const ask = () => {
      if (document.hidden || Date.now() - asked < EVERY_MS - 1000) return;
      asked = Date.now();
      void bridge.addonMarket().then(
        (m) => current && setQuotes(m.quotes),
        () => {},
      );
    };
    ask();
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener('visibilitychange', ask);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, []);

  return (
    <div className="flex h-6 shrink-0 items-center gap-3 border-t border-line bg-surface px-3" data-testid="market-strip">
      <button type="button" onClick={() => openAddon('market')} className="telemetry cursor-pointer text-ink-faint hover:text-ink">
        {tx('PİYASA')}
      </button>
      <QuoteRow quotes={quotes} />
    </div>
  );
}
