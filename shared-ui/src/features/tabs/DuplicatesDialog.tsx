import { useEffect, useMemo, useState } from 'react';
import { Button, Modal } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { repeated } from '../../lib/duplicates';
import { tx } from '../../lib/lang';
import { shortUrl } from '../../lib/telemetry';
import { useUI } from '../../store';
import { visibleIds } from '../../store/model';

/** Shows every tab that would close. Nothing is chosen for the user where a page may hold unsent text. */
export function DuplicatesDialog() {
  const tabs = useUI((s) => s.tabs);
  const watched = useUI((s) => !!s.vault?.data.settings.form_recovery);
  const found = useMemo(() => repeated(tabs, visibleIds(useUI.getState())), [tabs]);
  const [written, setWritten] = useState<ReadonlySet<string> | null>(null);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  const close = () => useUI.getState().openTool(null);

  useEffect(() => {
    let alive = true;
    const urls = repeated(useUI.getState().tabs, []).map((r) => r.keep.url);
    // Not knowing counts as "it may hold something".
    void bridge.pagesWithText(urls).then((some) => alive && setWritten(new Set(some)), () => alive && setWritten(new Set(urls)));
    return () => {
      alive = false;
    };
  }, []);

  const safe = (url: string) => watched && !!written && !written.has(url);
  const extra = found.flatMap((r) => r.extra);
  const chosen = extra.filter((t) => safe(t.url) !== changed.has(t.id));
  const toggle = (id: string) =>
    setChanged((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const tidy = () => {
    const s = useUI.getState();
    close();
    for (const t of chosen) s.closeTab(t.id);
    s.showToast(tx('{0} yinelenen sekme kapatıldı.', chosen.length), {
      label: tx('Geri al'),
      run: () => {
        for (let i = 0; i < chosen.length; i++) useUI.getState().reopenTab();
      },
    });
  };

  return (
    <Modal title={tx('Yinelenen sekmeler')} description={tx('Yalnız bu alanda, adresi ve hesabı aynı olan sekmeler. Sabit, gizli ve ses çalan sekmeler kapanmaz.')} onClose={close}>
      {extra.length === 0 ? (
        <p className="text-[13px] text-ink-dim">{tx('Aynı adresi gösteren başka sekme yok.')}</p>
      ) : (
        <ul className="max-h-72 space-y-3 overflow-y-auto">
          {found.map(({ keep, extra: same }) => (
            <li key={keep.id}>
              <p className="truncate text-[13px] font-medium" title={keep.url}>
                {keep.title} <span className="font-normal text-ink-dim">{shortUrl(keep.url)}</span>
              </p>
              {written && !safe(keep.url) && (
                <p className="text-xs text-warn">{watched ? tx('Bu sayfada gönderilmemiş yazı var.') : tx('Yarım kalan yazılar izlenmiyor; sayfada yazı olabilir.')}</p>
              )}
              {same.map((t, i) => (
                <label key={t.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[13px] text-ink-dim hover:bg-wash/[0.05]">
                  <input type="checkbox" checked={chosen.includes(t)} disabled={!written} onChange={() => toggle(t.id)} />
                  {tx('{0}. kopyayı kapat', i + 1)}
                </label>
              ))}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="quiet" onClick={close}>
          {tx('Vazgeç')}
        </Button>
        <Button variant="primary" disabled={chosen.length === 0} onClick={tidy}>
          {tx('{0} sekmeyi kapat', chosen.length)}
        </Button>
      </div>
    </Modal>
  );
}
