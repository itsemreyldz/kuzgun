import { locale, tx } from '../lib/lang';
import { ParcelCard } from './ParcelCard';
import { containerHint, containerOf } from '../lib/containers';
import { type FormEvent } from 'react';
import { useUI } from '../store';
import { sessionLine } from '../lib/digest';
import { shortUrl } from '../lib/telemetry';
import { NewsCard, PrivacyToday, QuickAccess, QuickNote, Stat } from './HomeCards';
import { HomeDeck, type HomeModule } from './HomeDeck';
import { Button } from './ui';
import { Lockup } from '../features/brand/Brand';
import { EyeOffIcon, SearchIcon } from './icons';

export { quickLinks, type QuickLink } from './HomeCards';

/** Search from the page itself. Typed addresses open as they would from the address bar. */
function SearchBox({ tabId }: { tabId: string }) {
  const cockpit = useUI((s) => s.vault?.data.settings.search_cockpit ?? true);
  const name = cockpit ? tx('KUZGUN Arama') : tx('DuckDuckGo ile ara');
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
          placeholder={tx('Ara veya adres gir')}
          autoComplete="off"
          spellCheck={false}
          className="h-10 w-full rounded-lg border border-line-strong bg-surface pl-9 pr-3 text-[13px] placeholder:text-ink-faint"
        />
      </div>
      <Button type="submit">{tx('Ara')}</Button>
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
  const turkish = useUI((s) => s.lang === 'tr');
  const shown = (id: HomeModule) => !data?.settings.home_hidden.includes(id);

  if (tab?.isPrivate) {
    return (
      <div className="flex h-full items-center justify-center overflow-y-auto bg-obsidian p-6" data-testid="start-page">
        <div className="max-w-md">
          <EyeOffIcon width={28} height={28} className="text-danger-ink" />
          <h1 className="mt-3 text-lg font-semibold">{tx('Gizli sekme')}</h1>
          <div className="my-4">
            <SearchBox tabId={tabId} />
          </div>
          {tab.container === 'temp' && <p className="mb-2 text-[13px]">{containerHint(containerOf('temp')!)}</p>}
          <p className="mt-1 text-[13px] text-ink-dim">
            {tx('Geçmişe ve oturuma yazılmaz; çerezler sekme kapanınca silinir. Servis sağlayıcınız ve siteler sizi yine görebilir.')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-obsidian px-6 py-8" data-testid="start-page">
      <div className="mx-auto flex max-w-3xl flex-col gap-7">
        <header className="flex justify-center pt-2">
          <h1 className="sr-only">{tx('Yeni sekme')}</h1>
          <Lockup search={data?.settings.search_cockpit ?? true} turkish={turkish} />
        </header>

        <SearchBox tabId={tabId} />

        <HomeDeck />

        {containerOf(tab?.container) && <p className="text-[13px] text-ink-dim">{containerHint(containerOf(tab?.container)!)}</p>}

        {vault?.restored_from != null && (
          <p role="status" className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[13px] text-warn">
            {tx('Kasa dosyaları okunamadı; {0} tarihli yedekten açıldı.', new Date(vault.restored_from).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }))}
          </p>
        )}

        {restore && (
          <section aria-label={tx('Neredeydim')} className="flex items-center gap-3 rounded-lg border border-line-strong bg-surface py-2 pl-3 pr-2">
            <h2 className="shrink-0 text-[13px] font-semibold">{tx('Neredeydim?')}</h2>
            <p className="min-w-0 flex-1 truncate text-[13px] text-ink-dim" title={restore.map((t) => `${t.title} — ${shortUrl(t.url)}`).join('\n')}>
              {tx('{0} • {1} sekme', sessionLine(restore), restore.length)}
            </p>
            <Button variant="quiet" onClick={() => useUI.getState().dismissRestore()}>
              {tx('Temiz başla')}
            </Button>
            <Button variant="primary" onClick={() => useUI.getState().restoreSession()}>
              {tx('Devam et')}
            </Button>
          </section>
        )}

        <ParcelCard tabId={tabId} />

        {shown('quick') && <QuickAccess />}

        {shown('today') && <PrivacyToday blocked={stats?.blocked_total ?? 0} />}

        {shown('note') && <QuickNote />}

        {shown('news') && <NewsCard />}

        {shown('vault') && <section aria-labelledby="privacy-h">
          <h2 id="privacy-h" className="telemetry mb-2 text-ink-faint">
            {tx('KASA VE GİZLİLİK ÖZETİ')}
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label={tx('ENGELLENEN')} value={stats?.blocked_total ?? 0}>
              {stats?.trackers ?? 0}{' '}{tx('izleyici •')}{' '}{stats?.ads ?? 0}{' '}{tx('reklam')}
            </Stat>
            <Stat label={tx('FİLTRE KURALI')} value={stats?.rules ?? 0}>
              {stats?.enabled === false ? tx('Kalkan kapalı') : stats?.list_version ? tx('Liste v{0}', stats.list_version) : tx('Kalkan açık')}
            </Stat>
            <Stat label={tx('YER İMİ')} value={data?.bookmarks.length ?? 0}>
              <button type="button" className="cursor-pointer text-accent hover:underline" onClick={() => useUI.getState().setPanel('bookmarks')}>
                {tx('Yönet')}
              </button>
            </Stat>
            <Stat label={tx('GEÇMİŞ KAYDI')} value={data?.history.length ?? 0}>
              <button type="button" className="cursor-pointer text-accent hover:underline" onClick={() => useUI.getState().setPanel('history')}>
                {data?.settings.save_history === false ? tx('Kayıt kapalı') : tx('Görüntüle')}
              </button>
            </Stat>
          </div>
          <p className="mt-2 text-xs text-ink-faint">
            {tx('Kasanız bu cihazda şifreli durur')}
            {vault?.key_locked ? tx(' ve anahtarı diske hiç yazılmaz.') : '.'}{' '}{tx('Sunucu veya hesap yoktur.')}
          </p>
        </section>}
      </div>
    </div>
  );
}
