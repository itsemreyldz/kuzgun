import { tx } from '../lib/lang';
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { part } from '../lib/part';
import { activeTab, SPLIT_MAX, SPLIT_MIN, useUI } from '../store';
import { useFrozen } from '../lib/freeze';
import { panes } from '../lib/panes';
import { tagOf } from '../lib/tags';
import type { Tab } from '../lib/types';
import { ErrorPage } from './ErrorPage';
import { ModuleBoundary } from './ModuleBoundary';
import { StartPage } from './StartPage';

const SettingsPage = part(() => import('../features/settings/SettingsPage'));
const CanvasPage = part(() => import('../features/canvas/CanvasPage'));
const StudioPage = part(() => import('../features/studio/StudioPage'));
const HealthPage = part(() => import('../features/health/HealthPage'));
const HistoryPage = part(() => import('../features/history/HistoryPage'));
const DownloadsPage = part(() => import('../features/downloads/DownloadsPage'));
const ReaderView = part(() => import('../features/reader/ReaderView'));
import { CloseIcon } from './icons';

const STEP = 0.02;

/**
 * Placeholder for a tab's website. The page itself is a native child webview
 * (see `src-tauri/src/panes.rs`), so it is not subject to X-Frame-Options;
 * this box only reports where the shell must draw it.
 */
export function NativePane({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const report = () => {
      const r = el.getBoundingClientRect();
      panes.setRect(id, r.width >= 1 && r.height >= 1 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null);
    };
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    window.addEventListener('resize', report);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', report);
      panes.setRect(id, null); // placeholder gone (tab switched, split closed, …): hide the page
    };
  }, [id]);

  // While something is shown over the page for a moment, its picture stands in for it.
  const picture = useFrozen((s) => s[id]);

  return (
    <div ref={box} data-testid="native-pane" data-pane-id={id} className="h-full w-full bg-obsidian">
      {picture && <img src={picture} alt="" className="h-full w-full" />}
    </div>
  );
}

const OWN_PAGES: Record<NonNullable<Tab['view']>, ReactNode> = {
  settings: <SettingsPage />,
  canvas: <CanvasPage />,
  studio: <StudioPage />,
  health: <HealthPage />,
  history: <HistoryPage />,
  downloads: <DownloadsPage />,
};

function Page({ tab }: { tab: Tab }) {
  if (tab.error) return <ErrorPage tab={tab} />;
  if (tab.asleep && tab.url) {
    return (
      <div className="grid h-full place-content-center gap-3 p-6 text-center text-ink">
        <p role="status">{tx('Canlı sekme sınırına ulaşıldı. Bir sekmeyi kapatıp yeniden deneyin.')}</p>
        <button type="button" className="text-accent" onClick={() => useUI.getState().selectTab(tab.id)}>{tx('Yeniden dene')}</button>
      </div>
    );
  }
  if (tab.view) {
    return (
      <ModuleBoundary>
        {OWN_PAGES[tab.view]}
      </ModuleBoundary>
    );
  }
  if (tab.reading && tab.url) {
    return (
      <ModuleBoundary>
          <ReaderView tab={tab} />
      </ModuleBoundary>
    );
  }
  return tab.url ? <NativePane id={tab.id} /> : <StartPage tabId={tab.id} />;
}

function PaneHeader({ tab, focused, children }: { tab: Tab; focused: boolean; children?: ReactNode }) {
  const tag = tagOf(tab.tag);
  return (
    <div className={`flex h-7 shrink-0 items-center gap-2 border-b border-line px-2 text-xs ${focused ? 'bg-raised text-ink' : 'bg-surface text-ink-dim'}`}>
      <button type="button" onClick={() => useUI.getState().selectTab(tab.id)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left">
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${tab.isPrivate ? 'bg-private' : focused ? 'bg-accent' : 'bg-wash/25'}`}
          aria-hidden="true"
        />
        <span className="truncate">{tab.title}</span>
        {tag && (
          <span className="telemetry shrink-0" style={{ color: tag.color }}>
            {tag.label}
          </span>
        )}
      </button>
      {children}
    </div>
  );
}

/**
 * Hosts one or two panes. The focused side carries an accent frame (drawn around
 * the native page, which would cover anything on top of it); the divider is
 * draggable and keyboard-operable.
 */
export function SplitViewManager() {
  // Only the split-pane picker needs the titles of background tabs.
  const tabs = useUI((s) => s.split.enabled ? s.tabs : undefined);
  const active = useUI((s) => activeTab(s) ?? s.tabs[0]);
  const activeId = useUI((s) => s.activeTabId);
  const split = useUI((s) => s.split);
  const setSplit = useUI((s) => s.setSplit);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => () => panes.suspend('drag', false), []);

  const left = tabs?.find((t) => t.id === split.left);
  const right = tabs?.find((t) => t.id === split.right);

  if (!tabs || !left || !right) {
    if (!active) return null;
    return (
      <div className="relative h-full min-h-0 flex-1" data-testid="pane-single">
        <Page key={active.id} tab={active} />
      </div>
    );
  }

  const vertical = split.orientation === 'row'; // panes side by side → separator is vertical
  const pct = Math.round(split.ratio * 100);

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setSplit({ ratio: vertical ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height });
  };

  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === (vertical ? 'ArrowLeft' : 'ArrowUp')) setSplit({ ratio: split.ratio - STEP });
    else if (e.key === (vertical ? 'ArrowRight' : 'ArrowDown')) setSplit({ ratio: split.ratio + STEP });
    else if (e.key === 'Home') setSplit({ ratio: SPLIT_MIN });
    else if (e.key === 'End') setSplit({ ratio: SPLIT_MAX });
    else if (e.key === 'Enter') setSplit({ ratio: 0.5 });
    else return;
    e.preventDefault();
  };

  const showOnRight = (id: string) => {
    const s = useUI.getState();
    s.selectTab(right.id); // focus the right side, so the chosen tab replaces it
    s.selectTab(id);
  };

  const frame = (id: string) =>
    `flex min-h-0 min-w-0 flex-col border-2 ${activeId === id ? 'border-accent/70' : 'border-transparent'}`;

  return (
    <div ref={box} data-testid="pane-split" className={`flex min-h-0 flex-1 ${vertical ? 'flex-row' : 'flex-col'}`}>
      <section
        aria-label={tx('Birinci bölme')}
        data-focused={activeId === left.id}
        className={frame(left.id)}
        style={{ flexBasis: `${split.ratio * 100}%`, flexGrow: 0, flexShrink: 0 }}
      >
        <PaneHeader tab={left} focused={activeId === left.id} />
        <div className="min-h-0 flex-1">
          <Page key={left.id} tab={left} />
        </div>
      </section>

      <div
        role="separator"
        tabIndex={0}
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        aria-label={tx('Bölme genişliği')}
        aria-valuemin={Math.round(SPLIT_MIN * 100)}
        aria-valuemax={Math.round(SPLIT_MAX * 100)}
        aria-valuenow={pct}
        aria-valuetext={tx('Birinci bölme yüzde {0}', pct)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          panes.suspend('drag', true); // a native page under the cursor would steal the drag
        }}
        onPointerUp={() => panes.suspend('drag', false)}
        onPointerCancel={() => panes.suspend('drag', false)}
        onLostPointerCapture={() => panes.suspend('drag', false)}
        onPointerMove={drag}
        onDoubleClick={() => setSplit({ ratio: 0.5 })}
        onKeyDown={key}
        className={`group relative shrink-0 touch-none bg-line transition-colors hover:bg-accent/50 focus-visible:bg-accent ${
          vertical ? 'w-1.5 cursor-col-resize' : 'h-1.5 cursor-row-resize'
        }`}
      >
        <span
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-faint group-hover:bg-accent ${
            vertical ? 'h-8 w-0.5' : 'h-0.5 w-8'
          }`}
          aria-hidden="true"
        />
      </div>

      <section aria-label={tx('İkinci bölme')} data-focused={activeId === right.id} className={`${frame(right.id)} flex-1`}>
        <PaneHeader tab={right} focused={activeId === right.id}>
          <select
            aria-label={tx('İkinci bölmede gösterilecek sekme')}
            value={right.id}
            onChange={(e) => showOnRight(e.target.value)}
            className="h-6 max-w-[40%] cursor-pointer rounded border border-line bg-obsidian px-1 text-[11px] text-ink"
          >
            {tabs
              .filter((t) => t.id !== left.id && t.isPrivate === left.isPrivate)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
          </select>
          <button
            type="button"
            aria-label={tx('Bölmeyi kapat')}
            onClick={() => useUI.getState().toggleSplit()}
            className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded text-ink-dim hover:bg-wash/10 hover:text-ink"
          >
            <CloseIcon width={14} height={14} />
          </button>
        </PaneHeader>
        <div className="min-h-0 flex-1">
          <Page key={right.id} tab={right} />
        </div>
      </section>
    </div>
  );
}
