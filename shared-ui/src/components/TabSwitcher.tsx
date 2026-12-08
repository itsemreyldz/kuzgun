import { tx } from '../lib/lang';
import { useEffect, useState } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { usePaneSuspend } from '../lib/panes';
import { thumbs } from '../lib/thumbs';
import { shortUrl } from '../lib/telemetry';
import { monogram } from './TabStrip';
import { EyeOffIcon } from './icons';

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
                className={`block w-full cursor-pointer overflow-hidden rounded-lg border text-left ${chosen ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-line-strong'}`}
              >
                {picture ? (
                  <img src={picture} alt="" className="aspect-[8/5] w-full object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid aspect-[8/5] w-full place-items-center bg-white/[0.05] font-mono text-lg font-semibold text-ink-dim">
                    {tab.isPrivate ? <EyeOffIcon width={20} height={20} /> : monogram(tab)}
                  </span>
                )}
                <span className="block truncate px-2 pt-1 text-xs">{tab.title}</span>
                <span className="block truncate px-2 pb-1.5 font-mono text-[10px] text-ink-faint">{tab.view ? `kuzgun://${tab.view}` : tab.url ? shortUrl(tab.url) : tx('yeni sekme')}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
