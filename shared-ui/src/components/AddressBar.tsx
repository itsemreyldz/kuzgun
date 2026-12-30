import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { tx } from '../lib/lang';
import { siteOf } from '../lib/site';
import { activeTab, useUI } from '../store';
import { hostOf } from '../lib/url';
import type { Tab } from '../lib/types';
import { LockIcon, RefreshIcon, ShieldIcon, StarIcon } from './icons';
import { OmniList, useOmni } from './omni';
import { ShieldPopover } from './ShieldPopover';
import { PermissionChip } from '../features/shield/PermissionChip';

export { prefetchTarget } from './omni';

/** The search field in the middle of a new tab (StartPage). */
export const HOME_SEARCH = 'home-search';

/** The address at rest: the site stands out, the rest steps back. Typing works on the whole address. */
function RestingAddress({ url }: { url: string }) {
  const host = hostOf(url);
  const at = host ? url.indexOf(host) : -1;
  if (at < 0) return null;
  const site = siteOf(url);
  const lead = host.endsWith(site) ? host.slice(0, host.length - site.length) : '';
  const scheme = url.slice(0, at);
  return (
    <span aria-hidden="true" className="kz-resting-address pointer-events-none absolute inset-0 truncate px-1.5 text-[13.5px] leading-8 text-ink-dim">
      {scheme === 'https://' ? '' : scheme}
      {lead === 'www.' ? '' : lead}
      <span className="font-medium text-ink">{lead ? site : host}</span>
      {url.slice(at + host.length).replace(/^\/$/, '')}
    </span>
  );
}

/** How the page came here. The shield beside it speaks of trackers, never of this. */
export function connectionOf(url: string): 'sealed' | 'open' | 'local' | null {
  if (/^https:/i.test(url)) return 'sealed';
  if (!/^http:/i.test(url)) return null;
  return /^(localhost|127(\.\d+){3}|\[::1\])$/i.test(hostOf(url)) ? 'local' : 'open';
}
export const CONNECTIONS = { sealed: () => tx('Şifreli bağlantı'), open: () => tx('Şifresiz bağlantı'), local: () => tx('Bu bilgisayardaki sayfa') };

/** The same for a tab; nothing was sent for a page that did not open, so nothing is said of a connection. */
export const connectionHere = (tab: Tab | undefined) => (!tab?.url || (tab.error && !['crashed', 'frozen', 'resend'].includes(tab.error.code)) ? null : connectionOf(tab.url));

/** In the single line only the site itself rests in the middle; the whole address comes with the focus. */
function RestingSite({ url, name, how }: { url: string; name?: string; how: ReturnType<typeof connectionOf> }) {
  const host = hostOf(url);
  return (
    <span aria-hidden="true" className="kz-resting-address kz-resting-site pointer-events-none absolute flex items-center justify-center gap-1.5 text-[13px]">
      {how === 'sealed' && <LockIcon width={13} height={13} className="shrink-0 text-ink-faint" />}
      {how === 'open' && <span className="shrink-0 rounded-[6px] bg-warn/12 px-1.5 text-[11px] leading-[18px] text-warn">{tx('Şifresiz')}</span>}
      {/* What is cut off is the front: the end of a name is the site, and must be seen. */}
      <span className={`truncate ${name ? 'text-ink-dim' : 'font-medium text-ink'}`} dir={name ? undefined : 'rtl'}>
        <bdi dir="ltr">{name ?? host.replace(/^www\./, '')}</bdi>
      </span>
    </span>
  );
}

/** Whether this very page was kept just now; a page that was already kept says nothing when its tab comes forward. */
function useKept(url: string, bookmarked: boolean): boolean {
  const [kept, setKept] = useState('');
  const before = useRef({ url, bookmarked });
  // Before the next picture: the star is never seen full first.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { url, bookmarked };
    if (was.url === url && was.bookmarked !== bookmarked) setKept(bookmarked ? url : '');
    else if (was.url !== url) setKept('');
  }, [url, bookmarked]);
  return !!kept && kept === url;
}

/** The address field: shield badge, suggestions from local data only, bookmark star. */
export function AddressBar({ style, oneRow = false }: { style?: CSSProperties; oneRow?: boolean }) {
  const tab = useUI(activeTab);
  const vault = useUI((s) => s.vault?.data);
  const shieldOn = useUI((s) => s.stats?.enabled !== false);
  const events = useUI((s) => s.events);
  const shieldOpen = useUI((s) => s.shieldOpen);
  const setShieldOpen = useUI((s) => s.setShieldOpen);
  const focusRequest = useUI((s) => s.addressFocus);

  const input = useRef<HTMLInputElement>(null);
  const omni = useOmni(input, tab?.view ? `kuzgun://${tab.view}` : (tab?.url ?? ''));
  // A new tab has its search in the middle; the field up here waits quietly until it is wanted.
  const resting = !!tab && !tab.url && !tab.view;

  useEffect(() => {
    if (!focusRequest) return;
    const home = document.getElementById(HOME_SEARCH) as HTMLInputElement | null;
    const field = home ?? input.current;
    field?.focus();
    field?.select();
  }, [focusRequest]);

  const site = siteOf(tab?.url);
  const excepted = !!site && !!vault?.shield_exceptions.includes(site);
  const paused = useUI((s) => !!s.shieldPauses[site]);
  const protecting = shieldOn && !excepted && !paused;
  // Every letter typed draws this anew, and an address costs something to take apart.
  const blockedHere = useMemo(() => (site ? events.filter((e) => siteOf(e.source) === site).length : 0), [events, site]);
  const how = connectionHere(tab);
  const atRest = omni.field.value === (tab?.view ? `kuzgun://${tab.view}` : tab?.url);
  const bookmarked = !!tab?.url && !!vault?.bookmarks.some((b) => b.url === tab.url);
  const kept = useKept(tab?.url ?? '', bookmarked);

  return (
    <div data-testid="address" className={`relative mx-auto w-full min-w-0 ${oneRow ? '' : 'max-w-2xl flex-1'}`} style={style}>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          omni.go();
        }}
        role="search"
        data-resting={resting || undefined}
        data-one-row={oneRow || undefined}
        data-keys={!tab?.url ? 'none' : tab.zoom && !tab.error ? 'more' : undefined}
        className="kz-address relative flex h-[34px] items-center gap-1 border pl-1 pr-1"
      >
        <button
          type="button"
          aria-label={tx('Kalkan denetimi')}
          aria-expanded={shieldOpen}
          data-protecting={protecting}
          title={protecting ? tx('Kalkan açık') : tx('Kalkan kapalı')}
          onClick={() => setShieldOpen(!shieldOpen)}
          className={`telemetry flex h-[26px] shrink-0 cursor-pointer items-center gap-1 rounded-[10px] px-1.5 transition-colors duration-150 ${
            protecting ? 'text-ink-dim hover:bg-wash/8 hover:text-ink' : 'bg-warn/10 text-warn hover:bg-warn/20'
          }`}
        >
          <ShieldIcon width={16} height={16} />
          {/* On is the ordinary state and needs no words on screen; off always does. */}
          <span className={protecting ? 'sr-only' : ''}>{protecting ? tx('Kalkan açık') : tx('Kalkan kapalı')}</span>
          {blockedHere > 0 && <span className="pr-0.5">{blockedHere}</span>}
        </button>
        <PermissionChip />
        <label htmlFor="address-bar" className="sr-only">
          {tx('Adres çubuğu')}
        </label>
        <div className="relative h-full min-w-0 flex-1">
          <input
          {...omni.field}
          id="address-bar"
          data-dressed={((site || (oneRow && tab?.view)) && atRest) || undefined}
          aria-describedby={how ? 'address-connection' : undefined}
          aria-controls="address-suggestions"
          aria-activedescendant={omni.index >= 0 ? `address-suggestion-${omni.index}` : undefined}
          onFocus={(e) => e.currentTarget.select()}
          placeholder={tab?.isPrivate ? tx('Gizli arama veya adres') : tx('Ara veya adres gir')}
          className="h-full w-full bg-transparent px-1.5 text-[13.5px] outline-none placeholder:text-ink-faint"
        />
          {!oneRow && site && tab?.url && atRest && <RestingAddress url={tab.url} />}
        </div>
        {oneRow && tab && (resting ? !omni.field.value : atRest && (site || tab.view)) && <RestingSite how={how} url={tab.url} name={resting ? tx('Yeni sekme') : tab.view ? tab.title : undefined} />}
        {how && (
          <span id="address-connection" className="sr-only">
            {CONNECTIONS[how]()}
          </span>
        )}
        {tab?.url && !tab.error && !!tab.zoom && (
          <button
            type="button"
            data-testid="page-zoom"
            title={tx('Sayfa %{0} boyutta. Gerçek boyuta dönmek için tıklayın (Ctrl+0)', tab.zoom)}
            onClick={() => void useUI.getState().zoomPage('reset')}
            className="telemetry h-[26px] shrink-0 cursor-pointer rounded-[10px] px-1.5 text-ink-dim hover:bg-wash/8 hover:text-ink"
          >
            {tx('%{0}', tab.zoom)}
          </button>
        )}
        {tab?.url && (
          <button
            type="button"
            data-star
            aria-label={bookmarked ? tx('Yer imini düzenle') : tx('Yer imi ekle')}
            aria-pressed={bookmarked}
            title={tx('{0} (Ctrl+D)', bookmarked ? tx('Yer imini düzenle') : tx('Yer imi ekle'))}
            onClick={() => void useUI.getState().bookmarkCurrent()}
            className={`grid h-[26px] w-[26px] shrink-0 cursor-pointer place-items-center rounded-[10px] hover:bg-wash/8 ${bookmarked ? 'text-accent' : 'text-ink-dim'}`}
          >
            <StarIcon width={16} height={16} fill={bookmarked ? 'currentColor' : 'none'} className={kept ? 'kz-kept' : undefined} />
          </button>
        )}
        {oneRow && tab?.url && (
          <button
            type="button"
            aria-label={tx('Yenile')}
            title={`${tx('Yenile')} (Ctrl+R)`}
            onClick={() => void useUI.getState().pageAction('reload')}
            className="grid h-[26px] w-[26px] shrink-0 cursor-pointer place-items-center rounded-[10px] text-ink-dim hover:bg-wash/8 hover:text-ink"
          >
            <RefreshIcon width={16} height={16} />
          </button>
        )}
      </form>

      <OmniList omni={omni} name="address" className="top-[42px]" />
      {shieldOpen && <ShieldPopover />}
    </div>
  );
}
