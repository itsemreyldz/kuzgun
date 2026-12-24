// Several tabs chosen at once in the tab list: Ctrl+click adds one, Shift+click takes all up to there.

import { useEffect, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { MenuItem } from '../../components/Menu';
import { CloseIcon, MoonIcon, PinIcon } from '../../components/icons';
import { freshName, groupNames } from '../../lib/groups';
import { tx } from '../../lib/lang';
import type { Tab } from '../../lib/types';
import { useUI, visibleIds } from '../../store';

const NONE: ReadonlySet<string> = new Set();

/** The chosen tabs of a list. `order`: the ids in sight, in the order they are drawn. */
export function useMarks(order: string[], activeId: string | null) {
  const [kept, setKept] = useState(NONE);
  const [anchor, setAnchor] = useState<string | null>(null);
  // Only what is in sight: a tab that was closed or folded away is never acted on.
  const inSight = order.filter((id) => kept.has(id));
  const marked: ReadonlySet<string> = inSight.length > 1 ? new Set(inSight) : NONE;

  const clear = () => {
    setKept(NONE);
    setAnchor(null);
  };
  const upTo = (id: string) => {
    const from = order.indexOf(anchor && order.includes(anchor) ? anchor : (activeId ?? id));
    const to = order.indexOf(id);
    if (from < 0 || to < 0) return;
    setAnchor(order[from]!);
    setKept(new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1)));
  };
  const toggle = (id: string) => {
    const next = new Set(marked.size ? marked : activeId && order.includes(activeId) ? [activeId] : []);
    if (!next.delete(id)) next.add(id);
    setAnchor(id);
    setKept(next);
  };

  // Escape lets go wherever the keyboard is, but not what a layer above asked for.
  const some = marked.size > 0;
  useEffect(() => {
    if (!some) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="dialog"], [role="menu"]')) clear();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [some]);

  return {
    marked,
    clear,
    upTo,
    /** A press on a tab: true when it chose tabs and must not open one. */
    press(e: MouseEvent, id: string): boolean {
      if (e.shiftKey) upTo(id);
      else if (e.ctrlKey || e.metaKey) toggle(id);
      else {
        clear();
        return false;
      }
      return true;
    },
    /** Ctrl+Space marks the tab under the keyboard. */
    key(e: KeyboardEvent, id: string | undefined): boolean {
      if (e.key !== ' ' || !e.ctrlKey || !id) return false;
      e.preventDefault();
      toggle(id);
      return true;
    },
  };
}

/** What can be done to all chosen tabs together. Pinned ones are never closed or grouped. */
export function markedItems(chosen: Tab[], done: () => void): MenuItem[] {
  const s = useUI.getState();
  const loose = chosen.filter((t) => !t.pinned);
  const ids = loose.map((t) => t.id);
  const shown = visibleIds(s);
  const tired = chosen.filter((t) => t.url && !t.asleep && !shown.includes(t.id));
  const after = (run: () => void) => () => {
    run();
    done();
  };
  return [
    {
      label: tx('Grup'),
      disabled: loose.length === 0,
      items: [
        { label: tx('Yeni grup'), run: after(() => s.groupThem(ids, freshName(s.tabs, loose[0]))) },
        ...groupNames(s.tabs).map((name) => ({ label: name, run: after(() => s.groupThem(ids, name)) })),
        { label: tx('Gruptan çıkar'), disabled: !loose.some((t) => t.group), separated: true, run: after(() => s.ungroup(ids)) },
      ],
    },
    {
      label: loose.length ? tx('{0} sekmeyi sabitle', loose.length) : tx('Sabitlemeyi kaldır'),
      icon: <PinIcon width={14} height={14} />,
      run: after(() => (loose.length ? loose : chosen).forEach((t) => s.togglePin(t.id))),
    },
    { label: tx('{0} sekmeyi uyut', tired.length), icon: <MoonIcon width={14} height={14} />, disabled: tired.length === 0, run: after(() => tired.forEach((t) => s.sleepTab(t.id))) },
    { label: tx('Seçimi bırak'), hint: 'Esc', run: done },
    {
      label: tx('{0} sekmeyi kapat', loose.length),
      icon: <CloseIcon width={14} height={14} />,
      separated: true,
      disabled: loose.length === 0,
      run: after(() => s.closeTabs(ids)),
    },
  ];
}
