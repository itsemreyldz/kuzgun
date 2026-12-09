import { useEffect } from 'react';
import { tx } from '../lib/lang';
import { thumbs } from '../lib/thumbs';
import { shortUrl } from '../lib/telemetry';
import { useUI } from '../store';
import { Modal } from './ui';
import { monogram } from './TabStrip';
import { CloseIcon, EyeOffIcon, PlusIcon } from './icons';

/** Picture the page that is on screen, then show the overview over it. */
export async function openTabOverview(): Promise<void> {
  const s = useUI.getState();
  if (s.activeTabId) await thumbs.capture(s.activeTabId);
  s.setOverviewOpen(true);
}

/** Every open tab as a card in a grid: the whole window at a glance, one click to jump. */
export function TabOverview() {
  const open = useUI((s) => s.overviewOpen);
  const tabs = useUI((s) => s.tabs);
  const activeId = useUI((s) => s.activeTabId);

  // Nothing left to show: the overview has no point.
  useEffect(() => {
    if (open && tabs.length === 0) useUI.getState().setOverviewOpen(false);
  }, [open, tabs.length]);

  if (!open) return null;
  const close = () => useUI.getState().setOverviewOpen(false);
  return (
    <Modal title={tx('Sekme özeti')} description={tx('{0} sekme', tabs.length)} onClose={close} className="max-w-5xl">
      <ul role="listbox" aria-label={tx('Açık sekmeler')} className="grid max-h-[65vh] grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3 overflow-y-auto p-1">
        {tabs.map((tab) => {
          const picture = tab.isPrivate ? undefined : thumbs.get(tab.id);
          const on = tab.id === activeId;
          return (
            <li key={tab.id} role="option" aria-selected={on} aria-label={tab.title} className="kz-card group relative">
              <button
                type="button"
                onClick={() => {
                  useUI.getState().selectTab(tab.id);
                  close();
                }}
                className={`block w-full cursor-pointer overflow-hidden rounded-lg border text-left ${on ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-line-strong'}`}
              >
                {picture ? (
                  <img src={picture} alt="" className="aspect-[8/5] w-full object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid aspect-[8/5] w-full place-items-center bg-wash/[0.05] font-mono text-lg font-semibold text-ink-dim">
                    {tab.isPrivate ? <EyeOffIcon width={20} height={20} /> : monogram(tab)}
                  </span>
                )}
                <span className="block truncate px-2 pt-1 text-xs">{tab.title}</span>
                <span className="block truncate px-2 pb-1.5 font-mono text-[10px] text-ink-faint">{tab.view ? `kuzgun://${tab.view}` : tab.url ? shortUrl(tab.url) : tx('yeni sekme')}</span>
              </button>
              {!tab.pinned && (
                <button
                  type="button"
                  aria-label={tx('{0} sekmesini kapat', tab.title)}
                  onClick={() => useUI.getState().closeTab(tab.id)}
                  className="absolute right-1.5 top-1.5 grid h-6 w-6 cursor-pointer place-items-center rounded-full bg-obsidian/80 text-ink-dim opacity-0 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <CloseIcon width={12} height={12} />
                </button>
              )}
            </li>
          );
        })}
        <li role="presentation">
          <button
            type="button"
            aria-label={tx('Yeni sekme')}
            onClick={() => {
              useUI.getState().newTab();
              close();
            }}
            className="grid aspect-[8/5] h-full min-h-24 w-full cursor-pointer place-items-center rounded-lg border border-dashed border-line text-ink-dim hover:border-line-strong hover:text-ink"
          >
            <PlusIcon width={22} height={22} />
          </button>
        </li>
      </ul>
    </Modal>
  );
}
