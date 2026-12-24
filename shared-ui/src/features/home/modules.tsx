import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { openUrl } from '../../components/BookmarksDrawer';
import { LayersIcon } from '../../components/icons';
import { Monogram } from '../../components/Monogram';
import { locale, mark, tx } from '../../lib/lang';
import { READING_FOLDER } from '../../lib/reading';
import { siteOf } from '../../lib/site';
import { SPACES } from '../../lib/spaces';
import { useUI } from '../../store';
import type { ActionId } from '../../lib/actionList';
import { ActionIcon, runAction } from '../actions/run';

export type HomeModule = 'quick' | 'clock' | 'actions' | 'recent' | 'reading' | 'spaces' | 'today' | 'note' | 'news' | 'vault';

/** Every module of the page in its own order. `wide`: only makes sense across the whole page. */
export const MODULES: { id: HomeModule; name: string; wide?: true }[] = [
  { id: 'clock', name: mark('Saat ve tarih'), wide: true },
  { id: 'quick', name: mark('Hızlı erişim'), wide: true },
  { id: 'actions', name: mark('Hızlı eylemler'), wide: true },
  { id: 'recent', name: mark('Son gezilenler') },
  { id: 'reading', name: mark('Okuma listesi') },
  { id: 'spaces', name: mark('Çalışma alanları') },
  { id: 'note', name: mark('Hızlı not') },
  { id: 'today', name: mark('Bugün korunanlar') },
  { id: 'news', name: mark('Haber akışı') },
  { id: 'vault', name: mark('Kasa özeti') },
];

/** The modules in the user's order; one that is new, or not named, keeps its place at the end. */
export function ordered(order: readonly string[]): typeof MODULES {
  const place = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length + MODULES.findIndex((m) => m.id === id));
  return [...MODULES].sort((a, b) => place(a.id) - place(b.id));
}

export function Heading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="kz-list-heading mb-2 text-ink-dim">
      {children}
    </h2>
  );
}

/** The time. It wakes once a minute, and only while this page is on screen. */
export function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const next = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      setNow(new Date());
      timer = window.setTimeout(next, 60_050 - (Date.now() % 60_000));
    };
    next();
    document.addEventListener('visibilitychange', next);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', next);
    };
  }, []);
  return (
    <section aria-label={tx('Saat ve tarih')} className="kz-over text-center">
      <time dateTime={now.toISOString()} className="block font-display text-[56px] leading-none font-semibold tracking-tight tabular-nums">
        {now.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}
      </time>
      <p className="mt-2 text-[15px]">{now.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    </section>
  );
}

/** Short names of their own where the page has little room. */
const QUICK: [ActionId, string][] = [
  ['private', mark('Gizli sekme')],
  ['passwords', mark('Parolalar')],
  ['records', mark('Notlar')],
  ['downloads', mark('İndirmeler')],
  ['palette', mark('Tüm komutlar')],
  ['settings', mark('Ayarlar')],
];

export function Actions() {
  return (
    <div role="group" aria-label={tx('Hızlı eylemler')} className="kz-over-tray mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-0.5 rounded-xl p-1">
      {QUICK.map(([id, name]) => (
        <button key={id} type="button" className="flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13px] text-ink-dim transition-colors hover:bg-wash/7 hover:text-ink" onClick={() => runAction(id)}>
          <ActionIcon id={id} />
          {tx(name)}
        </button>
      ))}
    </div>
  );
}

function Lines({ rows, empty }: { rows: { url: string; title: string }[]; empty: string }) {
  if (!rows.length) return <p className="py-1.5 text-[13px] text-ink-dim">{empty}</p>;
  return (
    <ul className="-mx-2">
      {rows.map((row) => (
        <li key={row.url}>
          <button type="button" title={row.url} onClick={(e) => openUrl(row.url, e)} className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left hover:bg-wash/5">
            <Monogram site={row} className="h-5 w-5 rounded-md text-[11px]" />
            <span className="min-w-0 flex-1 truncate text-[13px]">{row.title || row.url}</span>
            <span className="max-w-[40%] truncate text-xs text-ink-faint">{siteOf(row.url)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Recent() {
  const history = useUI((s) => s.vault?.data.history);
  const rows = useMemo(() => {
    const sites = new Set<string>();
    return [...(history ?? [])].sort((a, b) => b.last_visit_ms - a.last_visit_ms).filter((h) => !sites.has(siteOf(h.url)) && sites.add(siteOf(h.url))).slice(0, 5);
  }, [history]);
  return (
    <section aria-labelledby="recent-h">
      <Heading id="recent-h">{tx('Son gezilenler')}</Heading>
      <Lines rows={rows} empty={tx('Gezdiğiniz sayfalar burada görünür.')} />
    </section>
  );
}

export function Reading() {
  const bookmarks = useUI((s) => s.vault?.data.bookmarks);
  const rows = useMemo(() => (bookmarks ?? []).filter((b) => b.folder === READING_FOLDER).slice(-5).reverse(), [bookmarks]);
  return (
    <section aria-labelledby="reading-h">
      <Heading id="reading-h">{tx('Okuma listesi')}</Heading>
      <Lines rows={rows} empty={tx('Bir sekmeye sağ tıklayıp “Okuma listesine ekle” deyin.')} />
    </section>
  );
}

export function Spaces() {
  const space = useUI((s) => s.space);
  const parked = useUI((s) => s.parked);
  const open = useUI((s) => s.tabs.length);
  return (
    <section aria-labelledby="spaces-h">
      <Heading id="spaces-h">{tx('Çalışma alanları')}</Heading>
      <ul className="-mx-2">
        {SPACES.map((s) => {
          const count = s.id === space ? open : (parked[s.id]?.tabs.length ?? 0);
          return (
            <li key={s.id}>
              <button type="button" aria-current={s.id === space ? 'true' : undefined} onClick={() => useUI.getState().switchSpace(s.id)} className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-[13px] hover:bg-wash/5 aria-[current]:font-semibold">
                <LayersIcon width={16} height={16} className="text-ink-faint" />
                <span className="flex-1">{s.label}</span>
                <span className="text-xs text-ink-faint">{tx('{0} sekme', count)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
