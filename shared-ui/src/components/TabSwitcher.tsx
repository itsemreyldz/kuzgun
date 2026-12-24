import { tx } from '../lib/lang';
import { useEffect, useState } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { usePaneSuspend } from '../lib/panes';
import { thumbs } from '../lib/thumbs';
import { shortUrl } from '../lib/telemetry';
import { Monogram } from './Monogram';
import { TabMark } from './TabStrip';

/** A tap of Ctrl+Tab just switches; holding it longer than this shows the grid. */
export const SHOW_AFTER_MS = 180;

const COLUMNS = 4;

/** The Ctrl+Tab grid: arrows or Tab move, letting go of Ctrl (or Enter, or a click) jumps. */
export function TabSwitcher() {
  const switcher = useUI((s) => s.switcher);
  const tabs = useUI((s) => s.tabs);
  const [visible, setVisible] = useState(false);
  const open = switcher !== null;
  usePaneSuspend(visible, 'switcher');

  useEffect(() => {
    if (!open) {
      setVisible(false);
      return;
    }
    const ui = () => useUI.getState();
    let alive = true;
    const timer = window.setTimeout(async () => {
      // Pressed inside a page, Ctrl may have been let go before the keyboard came here.
      if (ui().switcher?.fromPage && !(await bridge.controlHeld().catch(() => false))) {
        if (alive) ui().commitSwitcher();
        return;
      }
      const current = ui().activeTabId;
      if (current) await thumbs.capture(current);
      if (alive) setVisible(true);
    }, SHOW_AFTER_MS);
    const down = (e: KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[e.key];
      if (step) ui().moveSwitcher(step);
      else if (e.key === 'Enter') ui().commitSwitcher();
      else if (e.key === 'Escape') ui().cancelSwitcher();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Control') ui().commitSwitcher();
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, [open]);

  if (!switcher || !visible) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-obsidian/70 p-6" onMouseDown={() => useUI.getState().cancelSwitcher()}>
      <ul
        role="listbox"
        aria-label={tx('Açık sekmeler')}
        className="glass kz-pop grid max-h-[80vh] gap-2 overflow-y-auto rounded-xl p-3"
        style={{ gridTemplateColumns: `repeat(${Math.min(COLUMNS, switcher.ids.length)}, 11rem)` }}
      >
        {switcher.ids.map((id, i) => {
          const tab = tabs.find((t) => t.id === id);
          if (!tab) return null;
          const picture = tab.isPrivate ? undefined : thumbs.get(id);
          const chosen = i === switcher.index;
          return (
            <li key={id} role="option" aria-selected={chosen} aria-label={tab.title}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => useUI.getState().commitSwitcher(id)}
                className={`block w-full cursor-pointer overflow-hidden rounded-xl text-left ${chosen ? 'bg-wash/[0.14] ring-2 ring-accent' : 'bg-wash/[0.045] hover:bg-wash/[0.08]'}`}
              >
                {picture ? (
                  <img src={picture} alt="" className="aspect-[8/5] w-full object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid aspect-[8/5] w-full place-items-center text-ink-dim">
                    {tab.isPrivate || tab.view || !tab.url ? <span className="flex scale-[2.4]"><TabMark t={tab} /></span> : <Monogram site={tab} className="h-11 w-11 rounded-xl text-lg" />}
                  </span>
                )}
                <span className="block truncate px-3 pt-2 text-[13px]">{tab.title}</span>
                <span className="block truncate px-3 pb-2.5 text-[11px] text-ink-dim">{tab.view ? `kuzgun://${tab.view}` : tab.url ? shortUrl(tab.url) : tx('yeni sekme')}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
