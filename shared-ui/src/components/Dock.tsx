import { tx } from '../lib/lang';
import { useState } from 'react';
import { useUI } from '../store';
import { dockPaneId } from '../lib/dock';
import type { DockApp } from '../lib/types';
import { Menu } from './Menu';
import { NativePane } from './SplitViewManager';
import { monogram } from './TabStrip';
import { CloseIcon, PlusIcon } from './icons';

const NONE: DockApp[] = [];

/** The thin bar of pinned web apps on the left edge, and the side pane of the open one. */
export function Dock() {
  const apps = useUI((s) => s.vault?.data.dock ?? NONE);
  const open = useUI((s) => s.dockOpen);
  const [menu, setMenu] = useState<{ app: DockApp; x: number; y: number } | null>(null);
  if (apps.length === 0) return null;
  const shown = apps.find((a) => a.url === open);

  return (
    <>
      <nav aria-label={tx('Hızlı Dok')} className="flex w-11 shrink-0 flex-col items-center gap-1.5 border-r border-line bg-surface py-2">
        {apps.map((app) => (
          <button
            key={app.url}
            type="button"
            aria-label={tx('{0} uygulamasını aç', app.title)}
            aria-pressed={app.url === open}
            title={app.title}
            onClick={() => useUI.getState().openDock(app.url)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu({ app, x: e.clientX, y: e.clientY });
            }}
            className={`grid h-8 w-8 cursor-pointer place-items-center rounded-md font-mono text-xs font-semibold transition-colors ${
              app.url === open ? 'bg-accent/20 text-ink ring-1 ring-accent' : 'bg-white/[0.08] text-ink-dim hover:text-ink'
            }`}
          >
            {monogram(app)}
          </button>
        ))}
        {menu && (
          <Menu
            label={menu.app.title}
            at={menu}
            onClose={() => setMenu(null)}
            items={[{ label: tx('Dok\'tan çıkar'), run: () => void useUI.getState().unpinDock(menu.app.url) }]}
          />
        )}
      </nav>
      {shown && (
        <section aria-label={tx('{0} yan bölmesi', shown.title)} className="flex w-[360px] max-w-[40%] shrink-0 flex-col border-r border-line">
          <div className="flex h-7 shrink-0 items-center gap-1 border-b border-line bg-surface px-2 text-xs">
            <span className="min-w-0 flex-1 truncate">{shown.title}</span>
            <button
              type="button"
              aria-label={tx('{0} sayfasını sekmede aç', shown.title)}
              title={tx('Sekmede aç')}
              onClick={() => {
                useUI.getState().newTab({ url: shown.url });
                useUI.getState().closeDock();
              }}
              className="grid h-5 w-5 cursor-pointer place-items-center rounded text-ink-dim hover:bg-white/10 hover:text-ink"
            >
              <PlusIcon width={12} height={12} />
            </button>
            <button
              type="button"
              aria-label={tx('Yan bölmeyi kapat')}
              title={tx('Kapat')}
              onClick={() => useUI.getState().closeDock()}
              className="grid h-5 w-5 cursor-pointer place-items-center rounded text-ink-dim hover:bg-white/10 hover:text-ink"
            >
              <CloseIcon width={12} height={12} />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <NativePane key={shown.url} id={dockPaneId(shown.url)} />
          </div>
        </section>
      )}
    </>
  );
}
