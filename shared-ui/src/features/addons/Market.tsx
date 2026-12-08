// Market and portfolio: public prices, what you hold and what it is worth in lira.

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button, Field, inputClass, Switch } from '../../components/ui';
import { complain } from './AddonsDrawer';
import { ASSETS, lira, nameOf, percent } from './quote';
import { QuoteRow } from './QuoteRow';
import { keep, useAddons } from './state';
import type { Asset, Holding, MarketData } from './types';

const number = (text: string) => Number(text.replace(',', '.')) || 0;

export default function Market() {
  const holdings = useAddons((s) => s.data?.holdings) ?? [];
  const strip = useAddons((s) => s.data?.strip) ?? false;
  const [market, setMarket] = useState<MarketData | null>(null);
  const [busy, setBusy] = useState(false);
  const [asset, setAsset] = useState<Asset>('fx');
  const [symbol, setSymbol] = useState('');
  const [amount, setAmount] = useState('');
  const [cost, setCost] = useState('');

  const refresh = useCallback(async () => {
    setBusy(true);
    await bridge.addonMarket().then(setMarket, complain);
    setBusy(false);
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const save = (next: Holding[], shown = strip) => bridge.addonHoldingsSet(next, shown).then((data) => {
    keep(data);
    return true;
  }, (e) => {
    complain(e);
    return false;
  });
  const add = async (event: FormEvent) => {
    event.preventDefault();
    const entry: Holding = { asset, symbol: asset === 'gold' ? 'XAU' : symbol.trim(), amount: number(amount), cost: number(cost) };
    if (await save([...holdings, entry])) {
      setSymbol('');
      setAmount('');
      setCost('');
      void refresh();
    }
  };

  const gain = market && market.paid > 0 ? (market.worth_of_paid / market.paid - 1) * 100 : null;
  const priceOf = (h: Holding) => market?.quotes.find((q) => q.asset === h.asset && q.symbol === h.symbol)?.lira;

  return (
    <div className="space-y-3">
      {market && <QuoteRow quotes={market.quotes} />}
      <div className="flex items-center gap-2">
        <Button disabled={busy} onClick={() => void refresh()}>
          {busy ? tx('Getiriliyor…') : tx('Yenile')}
        </Button>
        {market && <span className="telemetry text-ink-faint">{tx('KUR TARİHİ {0}', market.date)}</span>}
      </div>
      {market && market.failed.length > 0 && <p className="text-xs text-warn">{tx('Okunamayan: {0}', market.failed.join(', '))}</p>}
      {market && holdings.some((h) => h.amount > 0) && (
        <p className="text-[13px]" data-testid="portfolio">
          {tx('Toplam: {0}', lira(market.worth))}
          {gain !== null && <span className={gain >= 0 ? 'text-accent' : 'text-danger-ink'}> {percent(gain)}</span>}
        </p>
      )}
      <ul aria-label={tx('Varlıklar')} className="space-y-1">
        {holdings.map((h, i) => (
          <li key={`${h.asset} ${h.symbol} ${i}`} className="flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate font-mono">
              {nameOf(h)} {h.amount > 0 ? `× ${h.amount}` : ''}
            </span>
            {priceOf(h) !== undefined && h.amount > 0 && <span className="font-mono">{lira(priceOf(h)! * h.amount)}</span>}
            <Button variant="quiet" aria-label={tx('Sil: {0}', nameOf(h))} onClick={() => void save(holdings.filter((_, at) => at !== i))}>
              {tx('Sil')}
            </Button>
          </li>
        ))}
      </ul>
      <form className="space-y-2 border-t border-line pt-3" onSubmit={(e) => void add(e)}>
        <select aria-label={tx('Varlık türü')} value={asset} onChange={(e) => setAsset(e.target.value as Asset)} className={inputClass}>
          {(Object.keys(ASSETS) as Asset[]).map((a) => (
            <option key={a} value={a}>
              {tx(ASSETS[a])}
            </option>
          ))}
        </select>
        {asset !== 'gold' && <Field label={tx('Simge (USD, BTC, THYAO.IS)')} value={symbol} onChange={(e) => setSymbol(e.target.value)} />}
        <Field label={tx('Miktar (yalnız izlemek için boş)')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Field label={tx('Ödediğiniz toplam TL (isteğe bağlı)')} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
        <Button type="submit" disabled={asset !== 'gold' && !symbol.trim()}>
          {tx('Ekle')}
        </Button>
      </form>
      <Switch label={tx('Şeridi sayfaların altında göster')} description={tx('Beş dakikada bir, yalnız pencere görünürken yenilenir.')} checked={strip} onChange={(v) => void save(holdings, v)} />
      <p className="text-xs text-ink-faint">{tx('Kaynaklar: TCMB, gold-api.com, CoinGecko, Yahoo Finance (resmi olmayan). Yatırım tavsiyesi değildir.')}</p>
    </div>
  );
}
