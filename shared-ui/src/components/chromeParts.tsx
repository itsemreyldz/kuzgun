// The pieces both arrangements of the top bar are made of.
import { useEffect, useRef, useState } from 'react';
import { AMBIENTS, ambientOf } from '../lib/ambient';
import { CONTAINERS, openLabel } from '../lib/containers';
import { tx } from '../lib/lang';
import { GHOST_SPACE, SPACES, spaceOf } from '../lib/spaces';
import { Emblem } from '../features/brand/Brand';
import { endGuest } from '../features/usage/guest';
import { activeTab, hiddenIds, publicNetwork, useUI, type UIState } from '../store';
import type { Tab } from '../lib/types';
import { DownloadIcon, EyeOffIcon, GearIcon, GlobeIcon, GridIcon, KeyIcon, LayersIcon, LockIcon, MediaIcon, MiniIcon, MoonIcon, PlusIcon, RefreshIcon, SearchIcon, SidebarIcon, UserIcon, VolumeIcon } from './icons';
import { Menu, type MenuItem } from './Menu';
import { openTabOverview } from './TabOverview';
import { TrailButton } from './TrailButton';
import { IconButton } from './ui';

/** The tabs whose sound and video may be named here: not a private one from outside, not what a mode hides. */
export const listed = (s: UIState): Tab[] => {
  const hidden = hiddenIds(s);
  const privately = !!activeTab(s)?.isPrivate;
  return s.tabs.filter((t) => (!t.isPrivate || privately) && !hidden.includes(t.id));
};

/**
 * Everything that plays, one press away. The open tab carries a speaker of its own, so this key is a plain note for it; it
 * becomes a speaker, and names the tab, only for a sound that comes from somewhere else.
 */
export function MediaButton() {
  const open = useUI((s) => s.panel === 'media');
  const relevant = useUI((s) => {
    const tab = activeTab(s);
    return listed(s).some((t) => t.playing) || (!!tab && (s.mediaPages[tab.id]?.includes(tab.url) ?? false));
  });
  const elsewhere = useUI((s) => listed(s).find((t) => t.playing && !t.muted && t.id !== s.activeTabId)?.title ?? null);
  if (!relevant && !open) return null;
  const said = elsewhere === null ? undefined : tx('Başka sekmede çalıyor: {0}', elsewhere);
  return (
    <IconButton
      label={tx('Medya')}
      title={said ?? tx('Medya')}
      aria-description={said}
      data-elsewhere={said ? '' : undefined}
      pressed={open}
      onClick={() => useUI.getState().setPanel(open ? null : 'media')}
      className={said && !open ? 'text-accent' : ''}
    >
      {said ? <VolumeIcon width={16} height={16} /> : <MediaIcon width={16} height={16} />}
    </IconButton>
  );
}

/** Says all the time that this window is not the owner's; one press ends the session. */
export function GuestChip() {
  const guest = useUI((s) => !!s.info?.guest);
  if (!guest) return null;
  return (
    <button
      type="button"
      data-testid="guest-chip"
      title={tx('Misafir oturumunu bitir')}
      onClick={() => endGuest(useUI.getState())}
      className="kz-spot inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-wash/[0.08] px-2.5 text-xs font-medium text-ink hover:bg-wash/[0.14]"
    >
      <UserIcon width={14} height={14} />
      {tx('Misafir')}
      <span className="sr-only">: {tx('Misafir oturumunu bitir')}</span>
    </button>
  );
}

/** Counts up when there are more files of a kind than a moment ago; several at once count as one. */
function useArrivals(ready: number): number {
  const [count, setCount] = useState(0);
  const before = useRef({ ready, at: 0 });
  useEffect(() => {
    if (ready > before.current.ready && Date.now() - before.current.at > 1000) {
      setCount((n) => n + 1);
      before.current.at = Date.now();
    }
    before.current.ready = ready;
  }, [ready]);
  return count;
}

/** Downloads button with a count and overall progress while files are arriving. */
export function DownloadsButton({ quiet = false }: { quiet?: boolean }) {
  const downloads = useUI((s) => s.downloads);
  const shown = useUI((s) => activeTab(s)?.view === 'downloads');
  const active = downloads.filter((d) => d.state === 'active');
  const ready = downloads.filter((d) => d.state === 'ready').length;
  const paused = downloads.filter((d) => d.state === 'paused').length;
  const interrupted = downloads.filter((d) => d.state === 'interrupted').length;
  const failed = downloads.filter((d) => d.state === 'failed').length;
  const problems = interrupted + failed;
  const done = useArrivals(ready);
  const begun = useArrivals(active.length);
  const known = active.filter((d) => d.total > 0);
  const total = known.reduce((n, d) => n + d.total, 0);
  const percent = total ? Math.floor((known.reduce((n, d) => n + d.received, 0) / total) * 100) : null;
  const badge = problems ? `!${problems}` : active.length ? (percent === null ? `${active.length}` : `%${percent}`) : paused ? `${paused}` : ready ? `${ready}` : null;
  // On the single line it is there while there is something to say, and one press away in the menu otherwise.
  if (quiet && !badge && !shown) return null;
  const label = [
    active.length ? tx('İndirmeler: {0} sürüyor{1}', active.length, percent === null ? '' : tx(', yüzde {0}', percent)) : tx('İndirmeler'),
    paused ? tx('{0} duraklatıldı', paused) : '',
    interrupted ? tx('{0} yarıda kaldı', interrupted) : '',
    failed ? tx('{0} başarısız', failed) : '',
  ].filter(Boolean).join(', ');

  return (
    <IconButton
      label={label}
      hint="Ctrl+J"
      pressed={shown}
      onClick={() => useUI.getState().toggleView('downloads')}
      className={`relative ${badge ? 'px-1.5' : ''}`}
    >
      <span key={done} className={done ? 'kz-confirm' : undefined}>
        <DownloadIcon width={16} height={16} />
      </span>
      {badge && (
        <span key={begun} data-testid="download-badge" className={`${begun && active.length ? 'kz-land ' : ''}font-mono text-[10px] ${problems ? 'text-danger-ink' : active.length ? 'text-accent' : 'text-ink'}`}>
          {badge}
        </span>
      )}
      {percent !== null && (
        <span aria-hidden="true" className="absolute inset-x-1 bottom-0.5 h-px bg-wash/10">
          <span className="block h-px origin-left bg-accent" style={{ transform: `scaleX(${percent / 100})` }} />
        </span>
      )}
    </IconButton>
  );
}

/** The spaces as menu entries, with how many tabs each one holds. */
export function spaceItems(): MenuItem[] {
  const s = useUI.getState();
  return [...SPACES, GHOST_SPACE].map((space) => {
    const count = space.id === s.space ? s.tabs.length : (s.parked[space.id]?.tabs.length ?? 0);
    return {
      label: space.label,
      hint: count ? tx('{0} sekme', count) : undefined,
      checked: space.id === s.space,
      separated: space.id === 'ghost',
      run: () => s.switchSpace(space.id),
    };
  });
}

/** Which space is open, one click from the others. */
export function SpaceSwitcher() {
  const space = useUI((s) => s.space);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const { label, short } = spaceOf(space);
  return (
    <div data-tauri-drag-region className="flex shrink-0 items-center px-0.5">
      <button
        type="button"
        aria-label={tx('Çalışma alanı: {0}', label)}
        title={tx('Çalışma alanı: {0}', label)}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
        className={`flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-[11px] hover:bg-wash/[0.08] ${
          space === 'ghost' ? 'text-danger-ink' : space === 'daily' ? 'text-ink-faint' : 'text-accent'
        }`}
      >
        <LayersIcon width={15} height={15} />
        {space !== 'daily' && <span>{short}</span>}
      </button>
      {at && <Menu label={tx('Çalışma alanları')} at={at} items={spaceItems()} onClose={() => setAt(null)} />}
    </div>
  );
}

/** The three modes, plus what a mode hid. */
function ambientItems(): MenuItem[] {
  const s = useUI.getState();
  const modes: MenuItem[] = AMBIENTS.map((a) => ({ label: a.label, checked: s.ambient === a.id, run: () => s.setAmbient(a.id) }));
  if (s.ambient !== 'home') {
    modes.push({ label: tx('Gizlenen sekmeleri göster'), checked: s.revealed, separated: true, run: () => s.toggleRevealed() });
  }
  return modes;
}

/** Shown only while a mode or the sunset changes things, so they are never a mystery. */
export function AmbientChip() {
  const ambient = useUI((s) => s.ambient);
  const sunset = useUI((s) => s.sunset);
  const hidden = useUI((s) => hiddenIds(s).length);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  if (ambient === 'home' && !sunset) return null;
  const { label, hint } = ambient === 'home' ? { label: tx('Gün batımı'), hint: tx('Akşam görünümü: sıcak ton, sessiz uyarılar') } : ambientOf(ambient);
  return (
    <div data-tauri-drag-region className="flex shrink-0 items-center px-0.5">
      <button
        type="button"
        aria-label={tx('Ortam: {0}', label)}
        title={hint}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
        className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-[11px] text-warn hover:bg-wash/[0.08]"
      >
        <span>{label}</span>
        {hidden > 0 && <span className="text-ink-faint">{tx('{0} gizli', hidden)}</span>}
      </button>
      {at && <Menu label={tx('Ortam modları')} at={at} items={ambientItems()} onClose={() => setAt(null)} />}
    </div>
  );
}

/** Shown while a game has the machine to itself. */
export function GameChip() {
  if (!useUI((s) => s.pulse.active)) return null;
  return (
    <span role="status" className="telemetry shrink-0 rounded border border-accent/50 px-1.5 text-ink">
      {tx('Gamer Pulse aktif')}
    </span>
  );
}

/** One button for every place to be: the open tabs, the work spaces, and other kinds of tab. */
export function PlacesButton() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const items = (): MenuItem[] => {
    const s = useUI.getState();
    const settings = s.vault?.data.settings;
    return [
      { label: tx('Tüm sekmeler'), icon: <GridIcon width={16} height={16} />, hint: tx('{0} sekme', s.tabs.length), run: () => void openTabOverview() },
      { label: tx('Gizli sekme'), icon: <EyeOffIcon width={16} height={16} />, hint: 'Ctrl+Shift+N', run: () => s.newTab({ isPrivate: true }) },
      { label: tx('Ayrı hesapla sekme'), icon: <UserIcon width={16} height={16} />, items: CONTAINERS.map((c) => ({ label: openLabel(c), run: () => void s.newTab({ container: c.id }) })) },
      ...spaceItems().map((item, i) => (i === 0 ? { ...item, separated: true } : item)),
      { label: tx('Ortam modu'), icon: <MoonIcon width={16} height={16} />, separated: true, items: ambientItems() },
      ...(settings ? [{ label: tx('Dikey sekmeler'), icon: <SidebarIcon width={16} height={16} />, checked: settings.vertical_tabs, run: () => void s.saveSettings({ ...settings, vertical_tabs: !settings.vertical_tabs }) }] : []),
      { label: tx('Mini mod (tüm tarayıcı)'), icon: <MiniIcon width={16} height={16} />, run: () => s.setMini(true) },
      { label: tx('Notlar, kartlar, belgeler'), icon: <LockIcon width={16} height={16} />, separated: true, run: () => s.setPanel('records') },
    ];
  };
  return (
    <>
      <IconButton
        label={tx('Sekmeler ve çalışma alanları')}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 6 });
        }}
      >
        <LayersIcon width={16} height={16} />
      </IconButton>
      {at && <Menu label={tx('Sekmeler ve çalışma alanları')} at={at} items={items()} onClose={() => setAt(null)} />}
    </>
  );
}

/** The logo opens the quick launcher. */
export function Launcher() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const items = (): MenuItem[] => {
    const s = useUI.getState();
    return [
      { label: tx('Ana sayfa'), icon: <GlobeIcon width={14} height={14} />, run: () => s.activeTabId && s.goHome(s.activeTabId) },
      { label: tx('Yeni sekme'), icon: <PlusIcon width={14} height={14} />, hint: 'Ctrl+T', run: () => s.newTab() },
      { label: tx('Gizli sekme'), icon: <EyeOffIcon width={14} height={14} />, hint: 'Ctrl+Shift+N', run: () => s.newTab({ isPrivate: true }) },
      { label: tx('Gizli Hayalet Pencere'), icon: <EyeOffIcon width={14} height={14} />, checked: s.space === 'ghost', run: () => s.switchSpace('ghost') },
      { label: tx('Çalışma alanları'), icon: <LayersIcon width={14} height={14} />, separated: true, items: spaceItems() },
      { label: tx('Ortam modu'), icon: <MoonIcon width={14} height={14} />, items: ambientItems() },
      { label: tx('Mini mod (tüm tarayıcı)'), icon: <MiniIcon width={14} height={14} />, run: () => s.setMini(true) },
      { label: tx('Ayrı hesapla sekme'), icon: <UserIcon width={14} height={14} />, items: CONTAINERS.map((c) => ({ label: openLabel(c), run: () => void s.newTab({ container: c.id }) })) },
      { label: tx('Kasa ve parolalar'), icon: <KeyIcon width={14} height={14} />, separated: true, run: () => s.setPanel('passwords') },
      { label: tx('Notlar, kartlar, belgeler'), icon: <LockIcon width={14} height={14} />, run: () => s.setPanel('records') },
      { label: tx('Araçlar'), icon: <SearchIcon width={14} height={14} />, hint: 'Ctrl+K', run: () => s.setPalette(true) },
      { label: tx('Ayarlar'), icon: <GearIcon width={14} height={14} />, separated: true, run: () => s.openSettings() },
    ];
  };
  return (
    <div data-tauri-drag-region className="flex shrink-0 items-center pl-1.5">
      <IconButton
        label={tx('KUZGUN başlatıcı')}
        aria-haspopup="menu"
        aria-expanded={!!at}
        className="h-7 min-w-8"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <Emblem size={18} />
      </IconButton>
      {at && <Menu label={tx('KUZGUN başlatıcı')} at={at} items={items()} onClose={() => setAt(null)} />}
    </div>
  );
}

/** Back, forward, reload. On the single line the address keeps the reload button. */
export function NavigationButtons({ reload = true }: { reload?: boolean }) {
  const tab = useUI(activeTab);
  const pageAction = useUI((s) => s.pageAction);
  const hasPage = Boolean(tab?.url);
  return (
    <div className="kz-steer flex shrink-0 items-center" role="group" aria-label={tx('Gezinme')}>
      <TrailButton way="back" disabled={!hasPage || !!tab?.error} />
      <TrailButton way="forward" disabled={!hasPage || !!tab?.error} />
      {reload && (
        <IconButton label={tx('Yenile')} hint="Ctrl+R" disabled={!hasPage} onClick={() => void pageAction('reload')}>
          <RefreshIcon width={16} height={16} />
        </IconButton>
      )}
    </div>
  );
}

/** Shown while the extra care for a network without a password is on. */
export function OpenWifiChip() {
  const on = useUI(publicNetwork);
  if (!on) return null;
  return (
    <span role="status" className="telemetry shrink-0 text-warn" title={tx('Bu ağ parolasız: şifresiz sayfalar açılmadan önce sorulur, önceden bağlantı kurulmaz')}>
      {tx('Açık ağ • Sıkı koruma')}
    </span>
  );
}
