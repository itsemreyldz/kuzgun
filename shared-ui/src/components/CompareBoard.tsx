import { tx } from '../lib/lang';
import { useState } from 'react';
import { useUI } from '../store';
import { addToBoard } from '../features/canvas/add';
import { bridge, toCmdError } from '../lib/bridge';
import { boardRows, cheapest } from '../lib/compare';
import type { Product } from '../lib/types';
import { ContextCard, PanelActions, PanelFooter, Skeleton, wordsIn } from '../features/panel/parts';
import { GridIcon } from './icons';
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
  const table = rows.map((r) => r.join('\t')).join('\n');
  const compared = open.filter((t) => chosen.includes(t.id));
  const keep = () =>
    addToBoard('table', { title: tx('Karşılaştırma'), rows, w: Math.min(1200, 160 * (compared.length + 1)), h: 360 }).then(
      (board) => useUI.setState({ toast: tx('Tablo "{0}" panosuna eklendi.', board) }),
      (e) => useUI.setState({ toast: toCmdError(e).message }),
    );

  return (
    <Modal
      title={tx('Karşılaştırma tahtası')}
      icon={<GridIcon width={18} height={18} />}
      actions={<PanelActions title={tx('Karşılaştırma tahtası')} text={table} />}
      footer={<PanelFooter words={wordsIn(table)} engine={tx('Sayfa verisi')} />}
      description={tx('Seçtiğiniz sekmelerdeki ürün adı, fiyat ve özellikler yan yana dizilir. Bilgiler sayfanın kendi yazdığıdır.')}
      onClose={close}
      className={products ? 'max-w-4xl' : 'max-w-md'}
    >
      {products && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {compared.map((t) => (
            <ContextCard key={t.id} url={t.url} title={t.title} tabId={t.id} />
          ))}
        </div>
      )}
      {busy && <Skeleton label={tx('Sayfalar okunuyor…')} />}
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
        {products ? (
          <>
            <Button disabled={!rows.length} onClick={() => void keep()}>
              {tx('Tuvale ekle')}
            </Button>
            <Button onClick={() => setProducts(null)}>{tx('Sekmeleri değiştir')}</Button>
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
