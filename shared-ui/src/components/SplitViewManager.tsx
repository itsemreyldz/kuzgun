import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { useUI } from '../store';
import { panes } from '../lib/panes';
import type { Tab } from '../lib/types';
import { StartPage } from './StartPage';
import { CloseIcon } from './icons';

const STEP = 0.02;

/**
 * Placeholder for a tab's website. The page itself is a native child webview
 * (see `src-tauri/src/panes.rs`), so it is not subject to X-Frame-Options;
 * this box only reports where the shell must draw it.
 */
function NativePane({ tab }: { tab: Tab }) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const report = () => {
      const r = el.getBoundingClientRect();
      panes.setRect(tab.id, r.width >= 1 && r.height >= 1 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener('resize', report);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', report);
      panes.setRect(tab.id, null); // placeholder gone (tab switched, split closed, …): hide the page
    };
  }, [tab.id]);

  return <div ref={box} data-testid="native-pane" data-pane-id={tab.id} className="h-full w-full bg-black" />;
}

function Page({ tab }: { tab: Tab }) {
  return tab.url ? <NativePane tab={tab} /> : <StartPage tabId={tab.id} />;
}

function PaneHeader({ tab, children }: { tab: Tab; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-9 items-center gap-2 border-b border-line bg-black/60 px-3 text-xs text-ink-dim">
      <span className={`h-2 w-2 shrink-0 rounded-full ${tab.isPrivate ? 'bg-ghost' : 'bg-accent'}`} aria-hidden="true" />
      <span className="truncate">{tab.title}</span>
      {children}
    </div>
  );
}

/**
 * Hosts one or two panes. The second pane shows any other tab; the divider is
 * draggable (pointer) and keyboard-operable (arrow keys, Home/End).
 */
export function SplitViewManager() {
  const tabs = useUI((s) => s.tabs);
  const activeId = useUI((s) => s.activeTabId);
  const split = useUI((s) => s.split);
  const setSplit = useUI((s) => s.setSplit);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => () => panes.suspend('drag', false), []);

  const primary = tabs.find((t) => t.id === activeId) ?? tabs[0];
  const secondary = split.enabled ? tabs.find((t) => t.id === split.secondaryId) : undefined;
  if (!primary) return null;

  const vertical = split.orientation === 'row'; // panes side by side → separator is vertical

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const ratio = vertical ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
    setSplit({ ratio });
  };

  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const dec = vertical ? 'ArrowLeft' : 'ArrowUp';
    const inc = vertical ? 'ArrowRight' : 'ArrowDown';
    if (e.key === dec) setSplit({ ratio: split.ratio - STEP });
    else if (e.key === inc) setSplit({ ratio: split.ratio + STEP });
    else if (e.key === 'Home') setSplit({ ratio: 0.2 });
    else if (e.key === 'End') setSplit({ ratio: 0.8 });
    else if (e.key === 'Enter') setSplit({ ratio: 0.5 });
    else return;
    e.preventDefault();
  };

  if (!secondary) {
    return (
      <div className="relative h-full min-h-0 flex-1" data-testid="pane-single">
        <Page tab={primary} />
      </div>
    );
  }

  const others = tabs.filter((t) => t.id !== primary.id);
  const pct = Math.round(split.ratio * 100);

  return (
    <div
      ref={box}
      data-testid="pane-split"
      className={`flex min-h-0 flex-1 ${vertical ? 'flex-row' : 'flex-col'}`}
    >
      <section
        aria-label="Birinci bölme"
        className="flex min-h-0 min-w-0 flex-col"
        style={{ flexBasis: `${split.ratio * 100}%`, flexGrow: 0, flexShrink: 0 }}
      >
        <PaneHeader tab={primary} />
        <div className="min-h-0 flex-1">
          <Page tab={primary} />
        </div>
      </section>

      <div
        role="separator"
        tabIndex={0}
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        aria-label="Bölme genişliği"
        aria-valuemin={20}
        aria-valuemax={80}
        aria-valuenow={pct}
        aria-valuetext={`Birinci bölme yüzde ${pct}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          panes.suspend('drag', true); // a native page under the cursor would steal the drag
        }}
        onPointerUp={() => panes.suspend('drag', false)}
        onPointerCancel={() => panes.suspend('drag', false)}
        onLostPointerCapture={() => panes.suspend('drag', false)}
        onPointerMove={drag}
        onKeyDown={key}
        className={`group relative shrink-0 bg-line transition-colors hover:bg-accent/50 focus-visible:bg-accent ${
          vertical ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'
        } touch-none`}
      >
        <span
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-dim group-hover:bg-accent ${
            vertical ? 'h-10 w-0.5' : 'h-0.5 w-10'
          }`}
          aria-hidden="true"
        />
      </div>

      <section aria-label="İkinci bölme" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PaneHeader tab={secondary}>
          <label className="sr-only" htmlFor="second-pane-tab">
            İkinci bölmede gösterilecek sekme
          </label>
          <select
            id="second-pane-tab"
            value={secondary.id}
            onChange={(e) => setSplit({ secondaryId: e.target.value })}
            className="ml-auto min-h-8 max-w-[40%] cursor-pointer rounded-md border border-line bg-black px-2 text-xs text-ink"
          >
            {others.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Bölmeyi kapat"
            onClick={() => setSplit({ enabled: false })}
            className="min-h-8 min-w-8 cursor-pointer rounded-md text-ink-dim hover:bg-white/10 hover:text-ink"
          >
            <CloseIcon width={16} height={16} className="mx-auto" />
          </button>
        </PaneHeader>
        <div className="min-h-0 flex-1">
          <Page tab={secondary} />
        </div>
      </section>
    </div>
  );
}
