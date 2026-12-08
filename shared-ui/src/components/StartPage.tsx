import { ParcelCard } from './ParcelCard';
import { containerHint, containerOf } from '../lib/containers';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { savedData, savedTime, sessionLine } from '../lib/digest';
import { siteOf } from '../lib/site';
import { shortUrl } from '../lib/telemetry';
import { titleFor } from '../lib/url';
import { openUrl } from './BookmarksDrawer';
import { monogram } from './TabStrip';
import { Button, Kbd } from './ui';
import { EyeOffIcon, SearchIcon } from './icons';

const MAX_CARDS = 8;

export interface QuickLink {
  url: string;
  title: string;
  source: 'YER İMİ' | 'SIK ZİYARET';
}

/** Bookmarks first, then the most visited sites; one card per site. */
export function quickLinks(
  bookmarks: { url: string; title: string }[],
  history: { url: string; title: string; visits: number }[],
): QuickLink[] {
  const out: QuickLink[] = [];
  const sites = new Set<string>();
  const add = (url: string, title: string, source: QuickLink['source']) => {
    const key = siteOf(url) || url;
    if (out.length >= MAX_CARDS || sites.has(key)) return;
    sites.add(key);
    out.push({ url, title: title || titleFor(url), source });
  };
  for (const b of bookmarks) add(b.url, b.title, 'YER İMİ');
  for (const h of [...history].sort((a, b) => b.visits - a.visits)) add(h.url, h.title, 'SIK ZİYARET');
  return out;
}

function Stat({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-3">
      <p className="telemetry text-ink-faint">{label}</p>
      <p className="mt-1 font-mono text-xl font-semibold tabular-nums">{value}</p>
      <div className="mt-1 text-xs text-ink-dim">{children}</div>
    </div>
  );
}

/** What the shield saved in the last seven days; counted on this computer. */
function WeekCard({ blocked }: { blocked: number }) {
  const [week, setWeek] = useState(0);
  useEffect(() => {
    let alive = true;
    // Asked again only when something new was blocked.
    const ask = async () => {
      const n = await bridge.weeklySummary();
      if (alive) setWeek(n || 0);
    };
    void ask().catch(() => {});
    return () => {
      alive = false;
    };
  }, [blocked]);
  if (week === 0) return null;
  return (
    <section aria-labelledby="week-h">
      <h2 id="week-h" className="telemetry mb-2 text-ink-faint">
        BU HAFTA
      </h2>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="ENGELLENEN" value={week.toLocaleString('tr-TR')}>
          izleyici ve reklam isteği
        </Stat>
        <Stat label="KOTA (TAHMİNİ)" value={savedData(week)}>
          indirilmeyen veri
        </Stat>
        <Stat label="ZAMAN (TAHMİNİ)" value={savedTime(week)}>
          beklenmeyen süre
        </Stat>
      </div>
      <p className="mt-2 text-xs text-ink-faint">
        Yalnız bu bilgisayarda sayılır. Tahminler her engellenen isteği ortalama 60 KB ve 0,05 saniye kabul eder.
      </p>
    </section>
  );
}

/** Search from the page itself. Typed addresses open as they would from the address bar. */
function SearchBox({ tabId }: { tabId: string }) {
  const cockpit = useUI((s) => s.vault?.data.settings.search_cockpit ?? true);
  const name = cockpit ? 'KUZGUN Arama' : 'DuckDuckGo ile ara';
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const query = String(new FormData(e.currentTarget).get('q') ?? '').trim();
    if (query) void useUI.getState().navigate(tabId, query);
  };
  return (
    <form role="search" onSubmit={submit} className="flex w-full gap-2">
      <div className="relative min-w-0 flex-1">
        <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
        <input
          type="search"
          name="q"
          aria-label={name}
          placeholder={name}
          autoComplete="off"
          spellCheck={false}
          className="h-10 w-full rounded-lg border border-line-strong bg-surface pl-9 pr-3 text-[13px] placeholder:text-ink-faint"
        />
      </div>
      <Button type="submit">Ara</Button>
    </form>
  );
}

/** New-tab page: search, session restore, quick access, what the vault holds. */
export function StartPage({ tabId }: { tabId: string }) {
  const tab = useUI((s) => s.tabs.find((t) => t.id === tabId));
  const vault = useUI((s) => s.vault);
  const stats = useUI((s) => s.stats);
  const restore = useUI((s) => s.restore);
  const data = vault?.data;
  const links = useMemo(() => quickLinks(data?.bookmarks ?? [], data?.history ?? []), [data?.bookmarks, data?.history]);

  if (tab?.isPrivate) {
    return (
      <div className="flex h-full items-center justify-center overflow-y-auto bg-obsidian p-6" data-testid="start-page">
        <div className="max-w-md">
          <EyeOffIcon width={28} height={28} className="text-danger-ink" />
          <h1 className="mt-3 text-lg font-semibold">Gizli sekme</h1>
          <div className="my-4">
            <SearchBox tabId={tabId} />
          </div>
          {tab.container === 'temp' && <p className="mb-2 text-[13px]">{containerHint(containerOf('temp')!)}</p>}
          <p className="mt-1 text-[13px] text-ink-dim">
            Bu sekme geçmişe ve oturum kaydına yazılmaz, ön-bağlantı kullanmaz. Çerezleri sekme kapanınca silinir. İnternet
            servis sağlayıcınız ve ziyaret ettiğiniz siteler bağlantınızı yine görebilir.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-obsidian px-6 py-8" data-testid="start-page">
      <div className="mx-auto flex max-w-3xl flex-col gap-7">
        <header className="flex items-baseline justify-between gap-3">
          <h1 className="text-lg font-semibold">Yeni sekme</h1>
          <p className="text-xs text-ink-faint">
            Adres çubuğu <Kbd>Ctrl L</Kbd>
          </p>
        </header>

        <SearchBox tabId={tabId} />

        {containerOf(tab?.container) && <p className="text-[13px] text-ink-dim">{containerHint(containerOf(tab?.container)!)}</p>}

        {vault?.recovered && (
          <p role="status" className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[13px] text-warn">
            Kasanın bir kopyası bozulmuştu; sağlam yedekten açıldı.
          </p>
        )}

        {restore && (
          <section aria-label="Neredeydim" className="flex items-center gap-3 rounded-lg border border-line-strong bg-surface py-2 pl-3 pr-2">
            <h2 className="shrink-0 text-[13px] font-semibold">Neredeydim?</h2>
            <p className="min-w-0 flex-1 truncate text-[13px] text-ink-dim" title={restore.map((t) => `${t.title} — ${shortUrl(t.url)}`).join('\n')}>
              {sessionLine(restore)} • {restore.length} sekme
            </p>
            <Button variant="quiet" onClick={() => useUI.getState().dismissRestore()}>
              Temiz başla
            </Button>
            <Button variant="primary" onClick={() => useUI.getState().restoreSession()}>
              Devam et
            </Button>
          </section>
        )}

        <ParcelCard tabId={tabId} />

        <section aria-labelledby="quick-h">
          <h2 id="quick-h" className="telemetry mb-2 text-ink-faint">
            HIZLI ERİŞİM
          </h2>
          {links.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-xs text-ink-dim">
              Henüz kart yok. Yer imi ekledikçe ve gezindikçe burada görünecek.
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {links.map((l) => (
                <li key={l.url}>
                  <button
                    type="button"
                    onClick={(e) => openUrl(l.url, e)}
                    className="flex h-full w-full cursor-pointer flex-col gap-2 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:border-line-strong hover:bg-raised"
                  >
                    <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-md bg-white/[0.08] font-mono text-xs font-semibold">
                      {monogram(l)}
                    </span>
                    <span className="min-w-0 max-w-full">
                      <span className="block truncate text-[13px]">{l.title}</span>
                      <span className="telemetry block text-ink-faint">{l.source}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <WeekCard blocked={stats?.blocked_total ?? 0} />

        <section aria-labelledby="privacy-h">
          <h2 id="privacy-h" className="telemetry mb-2 text-ink-faint">
            KASA VE GİZLİLİK ÖZETİ
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="ENGELLENEN" value={stats?.blocked_total ?? 0}>
              {stats?.trackers ?? 0} izleyici • {stats?.ads ?? 0} reklam
            </Stat>
            <Stat label="FİLTRE KURALI" value={stats?.rules ?? 0}>
              {stats?.enabled === false ? 'Kalkan kapalı' : stats?.list_version ? `Liste v${stats.list_version}` : 'Kalkan açık'}
            </Stat>
            <Stat label="YER İMİ" value={data?.bookmarks.length ?? 0}>
              <button type="button" className="cursor-pointer text-accent hover:underline" onClick={() => useUI.getState().setPanel('bookmarks')}>
                Yönet
              </button>
            </Stat>
            <Stat label="GEÇMİŞ KAYDI" value={data?.history.length ?? 0}>
              <button type="button" className="cursor-pointer text-accent hover:underline" onClick={() => useUI.getState().setPanel('history')}>
                {data?.settings.save_history === false ? 'Kayıt kapalı' : 'Görüntüle'}
              </button>
            </Stat>
          </div>
          <p className="mt-2 text-xs text-ink-faint">
            Kasanız bu cihazda şifreli durur
            {vault?.key_locked ? ' ve anahtarı diske hiç yazılmaz.' : '.'} Sunucu veya hesap yoktur.
          </p>
        </section>
      </div>
    </div>
  );
}
