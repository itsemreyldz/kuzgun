// Resting on a tab shows what is in it: its picture, title, address and what it
// costs in memory. Nothing is measured or pictured until the pointer rests.

import { useEffect, useRef, useState } from 'react';
import { bridge } from '../../lib/bridge';
import { freeze, thaw, useFrozen } from '../../lib/freeze';
import { tx } from '../../lib/lang';
import { thumbs } from '../../lib/thumbs';
import type { Tab } from '../../lib/types';
import { useUI } from '../../store';
import { isLive, visibleIds } from '../../store/model';

const REST_MS = 600;
/** Long enough to cross to the next tab without the pages coming back. */
const LEAVE_MS = 150;
const WIDTH = 288;

interface Shown {
  id: string;
  x: number;
  y: number;
}

export function useHoverCard(vertical: boolean) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [memory, setMemory] = useState<{ id: string; text: string } | null>(null);
  const open = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const close = () => {
    clearTimeout(timer.current);
    if (!open.current) return;
    open.current = false;
    setShown(null);
    thaw();
  };

  const measure = (t: Tab) => {
    if (!isLive(t)) return setMemory({ id: t.id, text: t.asleep ? tx('Uyuyor. Seçtiğinizde sayfa yeniden yüklenir.') : '' });
    void bridge.paneMemory(t.id).then(
      (bytes) => bytes && setMemory({ id: t.id, text: tx('Sürece ayrılan özel bellek {0} MiB. Süreç paylaşılabilir.', Math.max(1, Math.round(bytes / 1_048_576))) }),
      () => {},
    );
  };

  const enter = (t: Tab, element: Element) => {
    clearTimeout(timer.current);
    const show = async () => {
      if (!open.current) {
        // With nothing on screen to picture (a start page), the card simply opens.
        if (!(await freeze(visibleIds(useUI.getState())))) return;
        open.current = true;
      }
      const r = element.getBoundingClientRect();
      setShown(vertical ? { id: t.id, x: r.right + 6, y: r.top } : { id: t.id, x: r.left, y: r.bottom + 4 });
      measure(t);
    };
    if (open.current) void show();
    else timer.current = setTimeout(() => void show(), REST_MS);
  };

  const leave = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(close, LEAVE_MS);
  };

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (open.current) thaw();
    },
    [],
  );

  return { enter, leave, close, card: shown && <Card shown={shown} memory={memory?.id === shown.id ? memory.text : ''} /> };
}

function Card({ shown, memory }: { shown: Shown; memory: string }) {
  const tab = useUI((s) => s.tabs.find((t) => t.id === shown.id));
  const frozen = useFrozen((s) => s[shown.id]);
  if (!tab) return null;
  const picture = tab.isPrivate ? undefined : (frozen ?? thumbs.get(tab.id));
  const left = Math.max(8, Math.min(shown.x, window.innerWidth - WIDTH - 8));
  return (
    <div role="tooltip" className="kz-pop pointer-events-none fixed z-50 overflow-hidden rounded-[14px] border border-line-strong bg-surface shadow-xl" style={{ left, top: shown.y, width: WIDTH }}>
      {picture && <img src={picture} alt="" className="h-36 w-full border-b border-line object-cover object-top" />}
      <div className="space-y-1 px-3.5 py-3">
        <p className="line-clamp-2 text-[13px] font-medium">{tab.title}</p>
        {tab.url && <p className="truncate text-xs text-ink-dim">{tab.url.replace(/^https?:\/\/(www\.)?/, '')}</p>}
        {memory && <p className="telemetry text-ink-faint">{memory}</p>}
        {tab.isPrivate && <p className="telemetry text-ink-faint">{tx('Gizli sekme: önizleme tutulmaz')}</p>}
      </div>
    </div>
  );
}
