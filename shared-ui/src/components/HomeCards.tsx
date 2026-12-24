import { tx, mark, locale } from '../lib/lang';
import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { savedData, savedTime } from '../lib/digest';
import { siteOf } from '../lib/site';
import { titleFor } from '../lib/url';
import type { PinnedSite } from '../lib/types';
import { openUrl } from './BookmarksDrawer';
import { Monogram } from './Monogram';
import { PinIcon } from './icons';
import { Button } from './ui';

const MAX_CARDS = 8;
// One shared empty list: a new one on every read would re-render for ever.
const NONE: PinnedSite[] = [];
const heading = 'kz-list-heading mb-3 text-ink-dim';
const field = 'h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-[13px] placeholder:text-ink-faint';

export interface QuickLink {
  url: string;
  title: string;
  source: 'Sabitli' | 'Yer imi' | 'Sık ziyaret';
}

/** Pinned sites in the user's order, then bookmarks, then the most visited; one card per site. */
export function quickLinks(
  bookmarks: { url: string; title: string }[],
  history: { url: string; title: string; visits: number }[],
  pins: PinnedSite[] = [],
): QuickLink[] {
  const out: QuickLink[] = pins.map((p) => ({ url: p.url, title: p.title || titleFor(p.url), source: mark('Sabitli') }));
  if (out.length >= MAX_CARDS) return out;
  const sites = new Set(pins.map((p) => siteOf(p.url) || p.url));
  const add = (url: string, title: string, source: QuickLink['source']) => {
    const key = siteOf(url) || url;
    if (out.length >= MAX_CARDS || sites.has(key)) return;
    sites.add(key);
    out.push({ url, title: title || titleFor(url), source });
  };
  for (const b of bookmarks) {
    add(b.url, b.title, mark('Yer imi'));
    if (out.length === MAX_CARDS) return out;
  }
  for (const h of [...history].sort((a, b) => b.visits - a.visits)) {
    add(h.url, h.title, mark('Sık ziyaret'));
    if (out.length === MAX_CARDS) break;
  }
  return out;
}

/** The list with the item at `from` moved to `to`. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function QuickAccess() {
  const all = useUI((s) => s.vault?.data.pins) ?? NONE;
  const space = useUI((s) => s.space);
  // A work space shows its own favourites first, then the ones that belong everywhere.
  const pins = useMemo(() => [...(space === 'daily' ? [] : all.filter((p) => p.space === space)), ...all.filter((p) => !p.space)], [all, space]);
  const bookmarks = useUI((s) => s.vault?.data.bookmarks);
  const history = useUI((s) => s.vault?.data.history);
  const links = useMemo(() => quickLinks(bookmarks ?? [], history ?? [], pins), [bookmarks, history, pins]);
  const [dragged, setDragged] = useState<number | null>(null);
  const save = (next: PinnedSite[]) => void useUI.getState().setPins([...next, ...all.filter((p) => !pins.includes(p))]);

  const onKey = (e: KeyboardEvent, index: number) => {
    const step = e.altKey ? (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0) : 0;
    if (!step) return;
    e.preventDefault();
    save(moved(pins, index, index + step));
  };

  // Nothing to offer yet: nothing is said about it either.
  if (links.length === 0) return null;
  return (
    <section aria-labelledby="quick-h" className="kz-shelf">
      <h2 id="quick-h" className="sr-only">
        {tx('Hızlı erişim')}
      </h2>
        <ul className="kz-links flex flex-wrap justify-center gap-x-1 gap-y-2">
          {links.map((l, index) => {
            const pinned = l.source === 'Sabitli';
            return (
              <li
                key={`${l.source} ${l.url}`}
                draggable={pinned}
                onDragStart={(e) => {
                  setDragged(index);
                  e.dataTransfer.setData('text/plain', l.url);
                }}
                onDragOver={(e) => {
                  if (pinned && dragged !== null) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (pinned && dragged !== null) save(moved(pins, dragged, index));
                  setDragged(null);
                }}
                onDragEnd={() => setDragged(null)}
                className="group relative w-[88px]"
              >
                <button
                  type="button"
                  onClick={(e) => openUrl(l.url, e)}
                  onKeyDown={pinned ? (e) => onKey(e, index) : undefined}
                  title={pinned ? tx('Sürükleyerek veya Alt+ok tuşlarıyla sıralayın') : l.title}
                  className="kz-link flex w-full cursor-pointer flex-col items-center gap-2 rounded-xl px-1 pt-2 pb-1.5"
                >
                  <Monogram site={l} className="kz-link-tile h-12 w-12 rounded-[14px] text-lg" />
                  <span className="block w-full truncate text-center text-xs text-ink-dim">{l.title}</span>
                  <span className="sr-only">{tx(l.source)}</span>
                </button>
                <button
                  type="button"
                  aria-label={`${pinned ? tx('Sabitlemeyi kaldır') : tx('Sabitle')}: ${l.title}`}
                  aria-pressed={pinned}
                  onClick={() => save(pinned ? pins.filter((_, i) => i !== index) : [...pins, { url: l.url, title: l.title, ...(space === 'daily' ? {} : { space }) }])}
                  title={pinned ? tx('Sabitlemeyi kaldır') : tx('Sabitle')}
                  className={`kz-tray absolute right-1 top-0.5 grid h-6 w-6 cursor-pointer place-items-center rounded-full opacity-0 transition-opacity duration-150 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 ${pinned ? 'text-accent' : 'text-ink-dim'}`}
                >
                  <PinIcon width={12} height={12} />
                </button>
              </li>
            );
          })}
        </ul>
    </section>
  );
}

export function Stat({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="telemetry text-ink-faint">{label}</p>
      <p className="mt-0.5 text-[22px] leading-tight font-semibold tracking-tight tabular-nums">{value}</p>
      <div className="mt-0.5 text-xs text-ink-dim">{children}</div>
    </div>
  );
}

/** What the shield stopped today and this week; counted on this computer. */
export function PrivacyToday({ blocked }: { blocked: number }) {
  const [summary, setSummary] = useState({ today: 0, week: 0 });
  useEffect(() => {
    let alive = true;
    // Asked again only when something new was blocked.
    const ask = async () => {
      const got = await bridge.privacySummary();
      if (alive && got) setSummary(got);
    };
    void ask().catch(() => {});
    return () => {
      alive = false;
    };
  }, [blocked]);
  if (summary.week === 0) return null;
  return (
    <section aria-labelledby="today-h">
      <h2 id="today-h" className={heading}>
        {tx('Bugün korunan gizlilik')}
      </h2>
      <div className="kz-stats">
        <Stat label={tx('Bugün')} value={summary.today.toLocaleString(locale())}>
          {tx('engellenen izleyici ve reklam')}
        </Stat>
        <Stat label={tx('Bu hafta')} value={summary.week.toLocaleString(locale())}>
          {tx('engellenen istek')}
        </Stat>
        <Stat label={tx('Kota (tahmini)')} value={savedData(summary.week)}>
          {tx('bu hafta indirilmeyen veri')}
        </Stat>
        <Stat label={tx('Zaman (tahmini)')} value={savedTime(summary.week)}>
          {tx('bu hafta beklenmeyen süre')}
        </Stat>
      </div>
      <p className="mt-2 text-xs text-ink-faint">
        {tx('Yalnız bu bilgisayarda sayılır. Tahminler her engellenen isteği ortalama 60 KB ve 0,05 saniye kabul eder.')}
      </p>
    </section>
  );
}

const newestFirst = (a: { published: string }, b: { published: string }) => (Date.parse(b.published) || 0) - (Date.parse(a.published) || 0);

const day = (published: string) => {
  const time = Date.parse(published);
  return time ? new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }) : '';
};

/** A reader without ads: titles only, fetched when the user asks. */
export function NewsCard() {
  const feeds = useUI((s) => s.vault?.data.feeds) ?? NONE;
  const news = useUI((s) => s.news);
  const [busy, setBusy] = useState(false);
  const items = useMemo(() => [...(news?.items ?? [])].sort(newestFirst).slice(0, 12), [news]);

  const work = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job();
    } finally {
      setBusy(false);
    }
  };
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const url = String(new FormData(form).get('feed') ?? '').trim();
    if (url) void work(() => useUI.getState().addFeed(url).then((ok) => ok && form.reset()));
  };

  return (
    <section aria-labelledby="news-h">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 id="news-h" className="kz-list-heading text-ink-dim">
          {tx('Haber akışı')}
        </h2>
        {feeds.length > 0 && (
          <Button variant="quiet" disabled={busy} onClick={() => void work(() => useUI.getState().loadNews())}>
            {news ? tx('Yenile') : tx('Haberleri getir')}
          </Button>
        )}
      </div>
      {items.length > 0 && (
        <ul className="mb-3 divide-y divide-line">
          {items.map((i) => (
            <li key={i.url}>
              <button type="button" onClick={(e) => openUrl(i.url, e)} className="flex w-full cursor-pointer items-baseline gap-3 rounded-md px-2 py-2.5 text-left hover:bg-wash/[0.05]">
                <span className="min-w-0 flex-1 truncate text-[13px]">{i.title}</span>
                <span className="telemetry shrink-0 text-ink-faint">
                  {i.feed} {day(i.published)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!!news?.failed.length && (
        <p role="status" className="mb-2 text-xs text-warn">
          {tx('Okunamayan akış: {0}', news.failed.join(', '))}
        </p>
      )}
      <details className="kz-tray rounded-xl px-4 py-2.5" open={feeds.length === 0 ? undefined : false}>
        <summary className="cursor-pointer text-[13px] text-ink-dim">{tx('Akışları düzenle ({0})', feeds.length)}</summary>
        <form onSubmit={add} className="mt-2 flex gap-2">
          <input name="feed" aria-label={tx('Haber akışı adresi (RSS)')} placeholder={tx('Haber akışı adresi (RSS)')} autoComplete="off" spellCheck={false} className={field} />
          <Button type="submit" disabled={busy}>
            {tx('Ekle')}
          </Button>
        </form>
        <ul className="mt-2">
          {feeds.map((f) => (
            <li key={f.url} className="flex min-h-8 items-center gap-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate" title={f.url}>
                {f.title}
              </span>
              <Button variant="quiet" aria-label={tx('Akışı kaldır: {0}', f.title)} onClick={() => void useUI.getState().removeFeed(f.url)}>
                {tx('Kaldır')}
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-ink-faint">{tx('Haberler yalnız siz isteyince, doğrudan sitenin kendisinden alınır; reklam ve resim gösterilmez.')}</p>
      </details>
    </section>
  );
}

/** Jot something down; it goes straight into the encrypted notes. */
export function QuickNote() {
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    try {
      await bridge.notesSave(null, body.split('\n')[0]!.slice(0, 80), body);
      setText('');
      setSaved(true);
    } catch {
      useUI.setState({ toast: tx('Not kaydedilemedi.') });
    }
  };
  return (
    <section aria-labelledby="note-h">
      <h2 id="note-h" className={heading}>
        {tx('Hızlı not')}
      </h2>
      <form onSubmit={(e) => void save(e)}>
        <textarea
          aria-label={tx('Hızlı not')}
          placeholder={tx('Aklınızdakini yazın')}
          rows={3}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSaved(false);
          }}
          className="kz-field kz-tray w-full resize-y rounded-xl p-3.5 text-[13px] placeholder:text-ink-faint"
        />
        <div className="mt-1 flex items-center justify-between gap-2">
          <p role="status" className="text-xs text-ink-faint">
            {saved ? tx('Not şifreli kasaya kaydedildi.') : tx('Notlar kasada şifreli durur.')}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="quiet" onClick={() => useUI.getState().setPanel('records')}>
              {tx('Notlarım')}
            </Button>
            <Button type="submit" disabled={!text.trim()}>
              {tx('Notu kaydet')}
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}
