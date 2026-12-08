import { tx } from '../lib/lang';
import { useState } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { boardRows, cheapest } from '../lib/compare';
import type { Product } from '../lib/types';
import { Button, Modal } from './ui';

const MAX = 6;
const close = () => useUI.getState().openTool(null);

/** Products from the chosen tabs, side by side. */
export function CompareBoard() {
  // Only a page that is loaded can be read.
  const [open] = useState(() => useUI.getState().tabs.filter((t) => t.url && !t.asleep && !t.error));
  const [chosen, setChosen] = useState<string[]>(() => open.slice(-MAX).map((t) => t.id));
  const [products, setProducts] = useState<(Product | null)[] | null>(null);
  const [busy, setBusy] = useState(false);

  const compare = async () => {
    setBusy(true);
    try {
      setProducts(await bridge.comparePages(chosen));
    } catch {
      useUI.setState({ toast: tx('Sayfalar okunamadı.') });
    } finally {
      setBusy(false);
    }
  };

  const rows = products ? boardRows(products) : [];
  const best = products ? cheapest(products) : null;

  return (
    <Modal
      title={tx('Karşılaştırma tahtası')}
      description={tx('Seçtiğiniz sekmelerdeki ürün adı, fiyat ve özellikler yan yana dizilir. Bilgiler sayfanın kendi yazdığıdır.')}
      onClose={close}
      className={products ? 'max-w-4xl' : 'max-w-md'}
    >
      {!products ? (
        open.length < 2 ? (
          <p className="mt-4 text-[13px] text-ink-dim">{tx('Karşılaştırmak için en az iki sayfa açık olmalı.')}</p>
        ) : (
          <fieldset className="mt-3 max-h-72 overflow-y-auto">
            <legend className="sr-only">{tx('Karşılaştırılacak sekmeler')}</legend>
            {open.map((t) => (
              <label key={t.id} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px]">
                <input
                  type="checkbox"
                  checked={chosen.includes(t.id)}
                  disabled={!chosen.includes(t.id) && chosen.length >= MAX}
                  onChange={() => setChosen((c) => (c.includes(t.id) ? c.filter((id) => id !== t.id) : [...c, t.id]))}
                  className="h-4 w-4 accent-[var(--kz-accent)]"
                />
                <span className="min-w-0 truncate">{t.title}</span>
              </label>
            ))}
          </fieldset>
        )
      ) : (
        <div className="mt-3 max-h-[60vh] overflow-auto">
          <table className="w-full border-collapse text-[13px]">
            <tbody>
              {rows.map(([label, ...cells]) => (
                <tr key={label} className="border-b border-line align-top">
                  <th scope="row" className="py-1.5 pr-3 text-left font-medium text-ink-dim">
                    {label}
                  </th>
                  {cells.map((cell, i) => (
                    <td key={i} className={`px-2 py-1.5 ${label === tx('Fiyat') && i === best ? 'font-semibold text-accent' : ''}`}>
                      {cell || '—'}
                      {label === tx('Fiyat') && i === best && <span className="telemetry ml-2">{tx('EN UCUZ')}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="quiet" onClick={close} data-autofocus>
          {tx('Kapat')}
        </Button>
        {products ? (
          <>
            <Button onClick={() => setProducts(null)}>{tx('Sekmeleri değiştir')}</Button>
            <Button variant="primary" onClick={() => void useUI.getState().copyText(rows.map((r) => r.join('\t')).join('\n'), tx('Tablo kopyalandı.'))}>
              {tx('Tabloyu kopyala')}
            </Button>
          </>
        ) : (
          <Button variant="primary" disabled={busy || chosen.length < 2} onClick={() => void compare()}>
            {tx('Karşılaştır')}
          </Button>
        )}
      </div>
    </Modal>
  );
}
