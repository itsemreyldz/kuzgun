import { useEffect } from 'react';
import { tx } from '../lib/lang';
import { thumbs } from '../lib/thumbs';
import { shortUrl } from '../lib/telemetry';
import { useUI } from '../store';
import { Modal } from './ui';
import { Monogram } from './Monogram';
import { TabMark } from './TabStrip';
import { CloseIcon, PlusIcon } from './icons';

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
                className={`block w-full cursor-pointer overflow-hidden rounded-xl text-left transition-colors duration-150 ${on ? 'bg-wash/[0.12]' : 'bg-wash/[0.045] hover:bg-wash/[0.08]'}`}
              >
                {picture ? (
                  <img src={picture} alt="" className="aspect-[8/5] w-full object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid aspect-[8/5] w-full place-items-center text-ink-dim">
                    {tab.isPrivate || tab.view || !tab.url ? <span className="flex scale-[2.4]"><TabMark t={tab} /></span> : <Monogram site={tab} className="h-11 w-11 rounded-xl text-lg" />}
                  </span>
                )}
                <span className={`block truncate px-3 pt-2 text-[13px] ${on ? 'font-semibold' : ''}`}>{tab.title}</span>
                <span className="block truncate px-3 pb-2.5 text-[11px] text-ink-dim">{tab.view ? `kuzgun://${tab.view}` : tab.url ? shortUrl(tab.url) : tx('yeni sekme')}</span>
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
            className="grid aspect-[8/5] h-full min-h-24 w-full cursor-pointer place-items-center rounded-xl bg-wash/[0.025] text-ink-dim transition-colors duration-150 hover:bg-wash/[0.06] hover:text-ink"
          >
            <PlusIcon width={22} height={22} />
          </button>
        </li>
      </ul>
    </Modal>
  );
}
