// The status capsule of the toolbar. It exists only while something is going on:
// a download, a waiting update, work by the local assistant, captions, game mode, a countdown or a
// page making sound. Clicking it lists them all, each with a way to get to it.

import { useState } from 'react';
import { useAi } from '../lib/aiState';
import { locale, tx } from '../lib/lang';
import type { DownloadItem, PulseStatus, Tab } from '../lib/types';
import { useUI } from '../store';
import { Menu, type MenuItem } from './Menu';

interface Sources {
  downloads: DownloadItem[];
  tabs: Tab[];
  pulse: PulseStatus;
  busy: string | null;
  captions: boolean;
  listening?: boolean;
  /** The version waiting to be installed. */
  update?: string;
}

/** One line per thing in progress, the most pressing first. */
export function activities({ downloads, tabs, pulse, busy, captions, listening, update }: Sources): MenuItem[] {
  const ui = () => useUI.getState();
  const out: MenuItem[] = [];
  // An open microphone comes first; choosing the line closes it.
  if (listening) out.push({ label: tx('Eller serbest dinliyor'), run: () => void import('../lib/aiSession').then((a) => a.setHandsFree(false)) });
  const active = downloads.filter((d) => d.state === 'active');
  if (active.length) {
    const sized = active.every((d) => d.total > 0);
    const percent = sized ? Math.floor((100 * active.reduce((n, d) => n + d.received, 0)) / active.reduce((n, d) => n + d.total, 0)) : null;
    const what = active.length === 1 ? active[0]!.file_name : tx('{0} indirme', active.length);
    out.push({ label: percent === null ? tx('İniyor • {0}', what) : tx('İniyor %{0} • {1}', percent, what), run: () => ui().setPanel('downloads') });
  }
  if (update) out.push({ label: tx('Yeni Güncelleme Hazır (v{0})', update), run: () => useUI.setState({ updateHiddenUntil: 0 }) });
  if (busy) out.push({ label: busy, run: () => ui().setPanel('ai') });
  if (captions) out.push({ label: tx('Canlı altyazı açık'), run: () => ui().setPanel('ai') });
  for (const tab of tabs) {
    if (tab.alarmAt === null) continue;
    const at = new Date(tab.alarmAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    out.push({ label: tx('Sayaç {0} • {1}', at, tab.title), run: () => ui().selectTab(tab.id) });
  }
  for (const tab of tabs) {
    if (tab.playing && !tab.muted) out.push({ label: tx('Ses çalıyor • {0}', tab.title), run: () => ui().selectTab(tab.id) });
  }
  // A game found by itself ends by itself; only the switch can be switched off here.
  if (pulse.active) out.push({ label: tx('Oyun modu açık'), disabled: !pulse.manual, run: () => void ui().toggleGameMode() });
  return out;
}

export function StatusPill() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const downloads = useUI((s) => s.downloads);
  const tabs = useUI((s) => s.tabs);
  const pulse = useUI((s) => s.pulse);
  const update = useUI((s) => s.update?.version);
  const busy = useAi((s) => s.busy);
  const captions = useAi((s) => !!s.captionsTab);
  const listening = useAi((s) => s.handsFree);

  const items = activities({ downloads, tabs, pulse, busy, captions, listening, update });
  if (items.length === 0) return null;

  return (
    <>
      <button
        type="button"
        data-testid="status-pill"
        aria-label={tx('Süren işler: {0}', items.length)}
        aria-haspopup="menu"
        aria-expanded={!!at}
        title={items.map((i) => i.label).join('\n')}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.right - 208, y: r.bottom + 4 });
        }}
        className="kz-pop kz-spot flex h-7 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-2.5 text-xs"
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
        <span className="hidden max-w-[150px] truncate lg:inline">{items[0]!.label}</span>
        <span className="telemetry text-ink-dim lg:hidden">{items.length}</span>
        {items.length > 1 && <span className="telemetry hidden text-ink-dim lg:inline">+{items.length - 1}</span>}
      </button>
      {at && <Menu label={tx('Süren işler')} at={at} items={items} onClose={() => setAt(null)} />}
    </>
  );
}
