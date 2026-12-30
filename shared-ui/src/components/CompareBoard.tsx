import { tx } from '../lib/lang';
import { useState } from 'react';
import { useUI } from '../store';
import { refusePassing } from '../lib/keeping';
import { addToBoard } from '../features/canvas/add';
import { bridge, toCmdError } from '../lib/bridge';
import { boardRows } from '../lib/compare';
import { BoardTable, type Column } from '../features/compare/BoardTable';
import { ContextCard, PanelActions, PanelFooter, Skeleton, wordsIn } from '../features/panel/parts';
import { GridIcon } from './icons';
import { Button, Modal } from './ui';

const MAX = 6;
const close = () => useUI.getState().openTool(null);

/** Products from the chosen tabs, side by side. */
export function CompareBoard() {
  // Only a page that is loaded can be read.
  const [open] = useState(() => {
    const s = useUI.getState();
    return s.tabs.filter((t) => t.url && !t.asleep && !t.error && (!t.isPrivate || t.id === s.activeTabId));
  });
  const [chosen, setChosen] = useState<string[]>(() => open.slice(-MAX).map((t) => t.id));
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const compare = async () => {
    setBusy(true);
    try {
      const tabs = chosen.flatMap((id) => open.filter((t) => t.id === id));
      const products = await bridge.comparePages(tabs.map((t) => t.id));
      setColumns(tabs.map((t, i) => ({ product: products[i] ?? null, tab: { id: t.id, url: t.url } })));
    } catch {
      useUI.setState({ toast: tx('Sayfalar okunamadı.') });
    } finally {
      setBusy(false);
    }
  };

  const byHand = () => {
    setColumns([...(columns ?? [{ product: null, tab: null }]), { product: null, tab: null }]);
    setEditing(true);
  };
  const rows = columns ? boardRows(columns.map((c) => c.product)) : [];
  const table = rows.map((r) => r.join('\t')).join('\n');
  const compared = open.filter((t) => columns?.some((c) => c.tab?.id === t.id));
  const keep = async () =>
    refusePassing() ||
    addToBoard('table', { title: tx('Karşılaştırma'), rows, w: Math.min(1200, 160 * ((columns?.length ?? 0) + 1)), h: 360 }).then(
      (board) => useUI.setState({ toast: tx('Tablo "{0}" panosuna eklendi.', board) }),
      (e) => useUI.setState({ toast: toCmdError(e).message }),
    );

  return (
    <Modal
      title={tx('Karşılaştırma tahtası')}
      icon={<GridIcon width={18} height={18} />}
      actions={<PanelActions title={tx('Karşılaştırma tahtası')} text={table} />}
      footer={<PanelFooter words={wordsIn(table)} engine={tx('Sayfa verisi')} />}
      description={tx('Seçtiğiniz sekmelerin adı, fiyatı ve özellikleri yan yana. Sayfadan okunur; elle düzeltebilirsiniz.')}
      onClose={close}
      className={columns ? 'max-w-4xl' : 'max-w-md'}
    >
      {compared.length > 0 && !editing && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {compared.map((t) => (
            <ContextCard key={t.id} url={t.url} title={t.title} tabId={t.id} />
          ))}
        </div>
      )}
      {busy && <Skeleton label={tx('Sayfalar okunuyor…')} />}
      {!columns ? (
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
          <BoardTable columns={columns} editing={editing} onChange={setColumns} />
        </div>
      )}
      {columns && <p className="mt-2 text-xs text-ink-dim">{tx('Metrekare fiyatı yalnız bütün sütunlarda aynı tür alan (net veya brüt) yazılıysa hesaplanır.')}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {columns ? (
          <>
            <Button variant="quiet" disabled={columns.length >= MAX} onClick={byHand}>
              {tx('Elle sütun ekle')}
            </Button>
            <Button aria-pressed={editing} onClick={() => setEditing(!editing)}>
              {editing ? tx('Tabloya dön') : tx('Elle düzelt')}
            </Button>
            <Button disabled={!rows.length} onClick={() => void keep()}>
              {tx('Tuvale ekle')}
            </Button>
            <Button onClick={() => (setColumns(null), setEditing(false))}>{tx('Sekmeleri değiştir')}</Button>
          </>
        ) : (
          <>
          <Button variant="quiet" onClick={byHand}>
            {tx('Elle doldur')}
          </Button>
          <Button variant="primary" disabled={busy || chosen.length < 2} onClick={() => void compare()}>
            {tx('Karşılaştır')}
          </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
