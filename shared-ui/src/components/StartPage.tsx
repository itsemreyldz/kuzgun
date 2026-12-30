import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Lockup } from '../features/brand/Brand';
import { Backdrop } from '../features/home/Backdrop';
import { inkOver, shownPicture } from '../lib/wallpapers';
import { useScene } from '../features/atmosphere/scene';
import { HomeEditor } from '../features/home/HomeEditor';
import { Actions, Clock, ordered, Reading, Recent, Spaces, type HomeModule } from '../features/home/modules';
import { containerHint, containerOf } from '../lib/containers';
import { sessionLine } from '../lib/digest';
import { locale, tx } from '../lib/lang';
import { shortUrl } from '../lib/telemetry';
import { part } from '../lib/part';
import { useSide } from '../lib/useSide';
import { useLook } from '../features/workspaces/useLook';
import { useUI, visibleIds } from '../store';
import { RecoveryCard } from '../features/sessions/RecoveryCard';
import { WhatsNew } from '../features/updates/WhatsNew';
import { JustUpdated, NewsDialog } from '../features/updates/News';
import { HOME_SEARCH } from './AddressBar';
import { NewsCard, PrivacyToday, QuickAccess, QuickNote, Stat } from './HomeCards';
import { ArrowIcon, EditIcon, EyeOffIcon, SearchIcon } from './icons';
import { OmniList, useOmni } from './omni';
import { ParcelCard } from './ParcelCard';
import { Button } from './ui';

/** Loaded only once an environment has been chosen. */
const Atmosphere = part(() => import('../features/atmosphere/Atmosphere'));
const Workshop = part(() => import('../features/atmosphere/yard/Workshop'));

export { quickLinks, type QuickLink } from './HomeCards';

/** The one search of a new tab. It knows what the address field knows. */
function SearchBox({ isPrivate }: { isPrivate?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const omni = useOmni(input, '');
  const cockpit = useUI((s) => s.vault?.data.settings.search_cockpit ?? true);
  return (
    <div className="relative z-20 mx-auto w-full max-w-[620px]">
      <form
        role="search"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          omni.go();
        }}
        className="kz-search flex h-[54px] w-full items-center gap-1 border pr-2 pl-1 transition-[border-color,box-shadow]"
      >
        <SearchIcon aria-hidden="true" className="pointer-events-none ml-4 shrink-0 text-ink-faint" />
        <input
          {...omni.field}
          id={HOME_SEARCH}
          type="search"
          aria-label={cockpit ? tx('KUZGUN Arama') : tx('DuckDuckGo ile ara')}
          aria-controls="home-suggestions"
          aria-activedescendant={omni.index >= 0 ? `home-suggestion-${omni.index}` : undefined}
          placeholder={isPrivate ? tx('Gizli arama veya adres') : tx('Ara veya adres gir')}
          className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-[15px] outline-none placeholder:text-ink-faint"
        />
        <button type="submit" aria-label={tx('Ara')} title={tx('Ara')} className="kz-go grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-[13px]">
          <ArrowIcon width={18} height={18} />
        </button>
      </form>
      <OmniList omni={omni} name="home" className="top-[60px]" />
    </div>
  );
}

function PrivateStart({ container }: { container: string | null | undefined }) {
  const guest = useUI((s) => !!s.info?.guest);
  return (
    <div className="kz-private flex h-full overflow-y-auto bg-obsidian p-6" data-testid="start-page">
      <div className="m-auto w-full max-w-[560px] text-center">
        <EyeOffIcon width={30} height={30} className="mx-auto text-private" />
        <h1 className="mt-4 text-[26px] font-semibold tracking-tight">{guest ? tx('Misafir oturumu') : tx('Gizli sekme')}</h1>
        <div className="mt-7 mb-6 text-left">
          <SearchBox isPrivate />
        </div>
        {container === 'temp' && <p className="mb-2 text-[13px]">{containerHint(containerOf('temp')!)}</p>}
        <p className="mx-auto max-w-[46ch] text-[13px] leading-relaxed text-pretty text-ink-dim">
          {guest ? `${tx('Bilgisayar sahibinin kasası bu pencerede açık değildir. Kapatınca geçmiş, çerezler ve girişler silinir.')} ${tx('Kaydettiğiniz dosyalar İndirilenler klasöründe kalır. Siteler ve ağ sizi yine görebilir.')}` : tx('Geçmişe ve oturuma yazılmaz; çerezler sekme kapanınca silinir. Servis sağlayıcınız ve siteler sizi yine görebilir.')}
        </p>
      </div>
    </div>
  );
}

function VaultSummary() {
  const { settings, keyLocked, bookmarks, history } = useUI(useShallow(({ vault }) => ({
    settings: vault?.data.settings,
    keyLocked: vault?.key_locked,
    bookmarks: vault?.data.bookmarks.length ?? 0,
    history: vault?.data.history.length ?? 0,
  })));
  const stats = useUI((s) => s.stats);
  return (
    <section aria-labelledby="privacy-h">
            <h2 id="privacy-h" className="kz-list-heading mb-3 text-ink-dim">
              {tx('Kasa ve gizlilik özeti')}
            </h2>
            <div className="kz-stats">
              <Stat label={tx('Engellenen')} value={stats?.blocked_total ?? 0}>
                {stats?.trackers ?? 0}{' '}{tx('izleyici •')}{' '}{stats?.ads ?? 0}{' '}{tx('reklam')}
              </Stat>
              <Stat label={tx('Filtre kuralı')} value={stats?.rules ?? 0}>
                {stats?.enabled === false ? tx('Kalkan kapalı') : stats?.list_version ? tx('Liste v{0}', stats.list_version) : tx('Kalkan açık')}
              </Stat>
              <Stat label={tx('Yer imi')} value={bookmarks}>
                <button type="button" className="cursor-pointer text-accent hover:underline" onClick={() => useUI.getState().setPanel('bookmarks')}>
                  {tx('Yönet')}
                </button>
              </Stat>
              <Stat label={tx('Geçmiş kaydı')} value={history}>
                <button type="button" className="cursor-pointer text-accent hover:underline" onClick={() => useUI.getState().openHistory()}>
                  {settings?.save_history === false ? tx('Kayıt kapalı') : tx('Görüntüle')}
                </button>
              </Stat>
            </div>
            <p className="mt-3 text-xs text-ink-faint">
              {tx('Kasanız bu cihazda şifreli durur')}
              {keyLocked ? tx(' ve anahtarı diske hiç yazılmaz.') : '.'}{' '}{tx('Sunucu veya hesap yoktur.')}
            </p>
          </section>
  );
}

/** New-tab page: one search, the favourites, and whatever else its owner asked for. */
export function StartPage({ tabId }: { tabId: string }) {
  const tab = useUI((s) => s.tabs.find((t) => t.id === tabId));
  const theme = useLook();
  const side = useSide(theme?.mode ?? 'system');
  const { settings, restored } = useUI(useShallow(({ vault }) => ({ settings: vault?.data.settings, restored: vault?.restored_from })));
  const blocked = useUI((s) => s.stats?.blocked_total ?? 0);
  const restore = useUI((s) => s.restore);
  const cutOff = useUI((s) => s.cutOff);
  const whatsNew = useUI((s) => !!s.vault?.data.whats_new);
  const arrived = useUI((s) => (s.updater.news ? s.updater.installed : null));
  const [reading, setReading] = useState(false);
  const whole = useUI((s) => !s.split.enabled);
  // Seen, not chosen: beside another page both are looked at, whichever of the two has the frame.
  const seen = useUI((s) => visibleIds(s).includes(tabId) && !s.ghost);
  const paused = useScene((s) => s.paused);
  const draft = useScene((s) => s.draft);
  const workshop = useScene((s) => s.building);
  const [editing, setEditing] = useState(false);
  const shown = (id: HomeModule) => !settings?.home_hidden.includes(id);

  if (tab?.isPrivate) return <PrivateStart container={tab.container} />;

  const parts: Partial<Record<HomeModule, () => ReactNode>> = {
    recent: () => <Recent />,
    reading: () => <Reading />,
    spaces: () => <Spaces />,
    note: () => <QuickNote />,
    today: () => <PrivacyToday blocked={blocked} />,
    news: () => <NewsCard />,
    vault: () => <VaultSummary />,
  };
  const modules = ordered(settings?.home_order ?? []).filter((m) => shown(m.id));
  const container = containerOf(tab?.container);
  const picture = shownPicture(theme?.wallpaper);
  // What the Theme Studio is trying out is seen here before it is kept.
  const chosen = draft ?? theme?.atmosphere;
  const scene = seen && chosen?.id ? { ...chosen, id: chosen.id } : null;
  const building = workshop && scene?.id === 'snow';
  const moves = !!scene && scene.id !== 'daylight';

  return (
    <div className="relative h-full overflow-hidden bg-obsidian" data-testid="start-page">
      {picture && theme && <Backdrop choice={picture} side={side} still={whole} />}
      {scene && <Atmosphere choice={scene} side={side} />}
      <div inert={building} className={`kz-home relative h-full overflow-y-auto px-5 ${building ? 'invisible' : ''}`} data-picture={picture ? inkOver(picture, side) : undefined}>
        <div className="mx-auto flex max-w-[760px] flex-col gap-6">
          <h1 className="sr-only">{tx('Yeni sekme')}</h1>
          {shown('clock') ? <Clock /> : <Lockup />}

          <SearchBox />

          {shown('quick') && <QuickAccess />}
          {shown('actions') && <Actions />}

          {container && <p className="kz-over-tray rounded-lg px-3 py-2 text-[13px] text-ink-dim">{containerHint(container)}</p>}

          {restored != null && (
            <p role="status" className="kz-over-tray rounded-lg px-3 py-2 text-[13px] text-warn">
              {tx('Kasa dosyaları okunamadı; {0} tarihli yedekten açıldı.', new Date(restored).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }))}
            </p>
          )}

          {cutOff && <RecoveryCard />}
          {whatsNew && !cutOff && <WhatsNew />}
          {arrived && !whatsNew && !cutOff && <JustUpdated onShow={() => setReading(true)} />}
          {restore && !cutOff && (
            <section aria-label={tx('Neredeydim')} className="kz-resume mx-auto flex w-full max-w-[620px] items-center gap-3 rounded-xl py-2 pl-4 pr-2">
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

          <div className="kz-modules">
            {modules
              .filter((m) => !m.wide)
              .map((m) => (
                <div key={m.id} data-module={m.id} className={`kz-module kz-tray ${settings?.home_wide.includes(m.id) ? 'kz-module-wide' : ''}`}>
                  {parts[m.id]?.()}
                </div>
              ))}
          </div>
        </div>
      </div>
      {reading && arrived && (
        <NewsDialog
          notes={arrived.notes}
          date={arrived.date}
          onClose={() => {
            setReading(false);
            void useUI.getState().seenUpdate();
          }}
        />
      )}
      {building && <Workshop />}
      {moves && !building && (
        <button type="button" aria-pressed={paused} onClick={() => useScene.getState().pause(!paused)} className="kz-edit kz-hold absolute bottom-4 left-4 flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs text-ink-dim hover:text-ink">
          {paused ? tx('Ortamı sürdür') : tx('Ortamı durdur')}
        </button>
      )}
      {!building && <button type="button" aria-label={tx('Sayfayı düzenle')} title={tx('Sayfayı düzenle')} aria-expanded={editing} onClick={() => setEditing(!editing)} className="kz-edit absolute right-4 bottom-4 flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs text-ink-dim hover:text-ink">
        <EditIcon width={15} height={15} aria-hidden="true" />
        {tx('Düzenle')}
      </button>}
      {editing && !building && <HomeEditor onClose={() => setEditing(false)} />}
    </div>
  );
}
