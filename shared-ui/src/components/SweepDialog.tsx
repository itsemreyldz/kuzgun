import { tx } from '../lib/lang';
import { useState } from 'react';
import { useUI } from '../store';
import { sweepable } from '../lib/sweep';
import { shortUrl } from '../lib/telemetry';
import { Button, Modal } from './ui';

/** Shows what would close before anything does; every row can be kept. */
export function SweepDialog({ keep }: { keep: string }) {
  const tabs = useUI((s) => s.tabs);
  const [spared, setSpared] = useState<ReadonlySet<string>>(new Set());
  const main = tabs.find((t) => t.id === keep);
  const found = sweepable(tabs, keep);
  const chosen = found.filter((t) => !spared.has(t.id));
  const close = () => useUI.getState().closeSweep();

  const toggle = (id: string) =>
    setSpared((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Modal
      title={tx('Sekme süpürgesi')}
      description={main ? tx('“{0}” açık kalır; aynı konudaki sekmeler kapanır.', main.title) : undefined}
      onClose={close}
    >
      {found.length === 0 ? (
        <p className="text-[13px] text-ink-dim">{tx('Bu sekmeyle aynı konuda başka sekme bulunamadı.')}</p>
      ) : (
        <>
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {found.map((t) => (
              <li key={t.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[13px] hover:bg-white/[0.05]">
                  <input type="checkbox" checked={!spared.has(t.id)} onChange={() => toggle(t.id)} />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  <span className="max-w-[40%] truncate font-mono text-[11px] text-ink-faint">{shortUrl(t.url)}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-faint">{tx('Kapanan sekmeler Ctrl+Shift+T ile geri açılır.')}</p>
        </>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="quiet" onClick={close}>
          {tx('Vazgeç')}
        </Button>
        <Button variant="primary" disabled={chosen.length === 0} onClick={() => useUI.getState().runSweep(chosen.map((t) => t.id))}>
          {tx('{0} sekmeyi kapat', chosen.length)}
        </Button>
      </div>
    </Modal>
  );
}
