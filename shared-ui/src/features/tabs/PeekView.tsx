import { useEffect, useRef } from 'react';
import { CloseIcon, GlobeIcon, LockIcon, PlusIcon, SplitIcon } from '../../components/icons';
import { NativePane } from '../../components/SplitViewManager';
import { Button, IconButton, useDialogFocus } from '../../components/ui';
import { containerOf } from '../../lib/containers';
import { tx } from '../../lib/lang';
import { panes, usePaneSuspend } from '../../lib/panes';
import { useUI } from '../../store';
import type { Peek } from '../../store/types';

/** A link above its page. The address is drawn by KUZGUN, where the page cannot reach. */
export function PeekView() {
  const peek = useUI((s) => s.peek);
  return peek ? <Shown peek={peek} /> : null;
}

function Shown({ peek }: { peek: Peek }) {
  const box = useRef<HTMLElement>(null);
  const { closePeek, keepPeek } = useUI.getState();
  const splitFree = useUI((s) => !!s.peek?.from);
  useDialogFocus(box, closePeek);
  // Before the cover looks for pages to picture: this one is not under it.
  if (panes.raised() !== peek.id) panes.raise(peek.id);
  useEffect(() => () => panes.raise(null), []);
  usePaneSuspend(true, 'peek');

  const url = new URL(peek.url);
  const account = containerOf(peek.container)?.label;
  return (
    <div className="absolute inset-0 z-30 flex justify-center bg-black/45 px-[5%] pt-3 pb-4" onMouseDown={(e) => e.target === e.currentTarget && closePeek()}>
      <section ref={box} role="dialog" aria-modal="true" aria-label={tx('Önizleme: {0}', url.hostname)} data-testid="peek" className="flex min-w-0 max-w-[1100px] flex-1 flex-col overflow-hidden rounded-xl border border-line-strong bg-raised shadow-2xl">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line pr-1.5 pl-3">
          {url.protocol === 'https:' ? <LockIcon width={14} height={14} className="shrink-0 text-ink-dim" aria-label={tx('Şifreli bağlantı')} /> : <GlobeIcon width={14} height={14} className="shrink-0 text-warn" aria-label={tx('Şifresiz bağlantı')} />}
          <p className="min-w-0 flex-1 truncate text-[13px] text-ink-dim" title={peek.url} data-testid="peek-address">
            <span className="font-semibold text-ink">{url.host}</span>
            {url.pathname + url.search + url.hash}
          </p>
          {(peek.isPrivate || account) && <span className="shrink-0 text-xs text-ink-dim">{peek.isPrivate ? tx('Gizli') : tx('{0} hesabı', account!)}</span>}
          <Button variant="quiet" onClick={() => keepPeek()} data-autofocus>
            <PlusIcon width={14} height={14} />
            {tx('Sekmeye taşı')}
          </Button>
          {splitFree && (
            <IconButton label={tx('Yan yana aç')} onClick={() => keepPeek(true)}>
              <SplitIcon width={16} height={16} />
            </IconButton>
          )}
          <IconButton label={tx('Önizlemeyi kapat')} onClick={closePeek}>
            <CloseIcon width={16} height={16} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1">
          {peek.failed ? (
            <div className="grid h-full place-content-center gap-3 p-6 text-center">
              <p role="alert" className="text-[13px] text-ink-dim">
                {tx('Bu adres önizlemede açılamadı. Nedenini ve seçenekleri sekmede görürsünüz.')}
              </p>
              <Button onClick={() => keepPeek()}>{tx('Sekmede aç')}</Button>
            </div>
          ) : (
            <NativePane id={peek.id} />
          )}
        </div>
      </section>
    </div>
  );
}
