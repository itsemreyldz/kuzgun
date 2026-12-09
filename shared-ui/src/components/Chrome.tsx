import { tx } from '../lib/lang';
import { useEffect, useState } from 'react';
import { activeTab, hiddenIds, isLive, publicNetwork, useUI } from '../store';
import { hearing, useHeld } from '../store/audioDebounce';
import { bridge, windowControls } from '../lib/bridge';
import { pastSignIn } from '../lib/accounts';
import { AMBIENTS, ambientOf } from '../lib/ambient';
import { CONTAINERS, openLabel } from '../lib/containers';
import { AddressBar } from './AddressBar';
import { Menu, type MenuItem } from './Menu';
import { openRing } from './RadialCommandRing';
import { TabStrip } from './TabStrip';
import { IconButton, Kbd, Telemetry } from './ui';
import {
  BackIcon,
  ClockIcon,
  CloseIcon,
  NoteIcon,
  DownloadIcon,
  EraserIcon,
  EyeIcon,
  EyeOffIcon,
  ForwardIcon,
  GamepadIcon,
  GearIcon,
  GridIcon,
  ActivityIcon,
  GlobeIcon,
  KeyIcon,
  PuzzleIcon,
  SyncIcon,
  UserIcon,
  LockIcon,
  MaximizeIcon,
  MinimizeIcon,
  MoonIcon,
  MoreIcon,
  PaletteIcon,
  PipIcon,
  PlusIcon,
  QrIcon,
  RefreshIcon,
  RestoreIcon,
  RingIcon,
  ScanIcon,
  SearchIcon,
  SparkIcon,
  SplitIcon,
  StarIcon,
  VolumeIcon,
  FolderIcon,
} from './icons';
import { GHOST_SPACE, SPACES, spaceOf } from '../lib/spaces';
import { StatusPill } from './StatusPill';
import RecordingChip from '../features/studio/RecordingChip';
import BridgeChip from '../features/mesh/BridgeChip';
import FocusChip from '../features/addons/FocusChip';
import { useSiteTint } from './useSiteTint';

function WindowControls({ light = false }: { light?: boolean }) {
  const [maxed, setMaxed] = useState(false);
  const unlocked = useUI((s) => s.phase === 'unlocked' && !s.welcome);

  useEffect(() => {
    let alive = true;
    let off: () => void = () => {};
    const sync = () => void windowControls.isMaximized().then((m) => alive && setMaxed(m));
    sync();
    void windowControls.onResized(sync).then((un) => (alive ? (off = un) : un()));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const base = `grid w-11 cursor-pointer place-items-center transition-colors duration-150 focus-visible:-outline-offset-2 ${light ? 'text-stone-600' : 'text-ink-dim'}`;
  const hover = light ? 'hover:bg-black/10 hover:text-stone-900' : 'hover:bg-wash/10 hover:text-ink';
  return (
    <div className="flex shrink-0 items-stretch" role="group" aria-label={tx('Pencere denetimleri')}>
      {!light && unlocked && (
        <button type="button" aria-label={tx('Mini mod')} title={tx('Mini mod: köşede küçük şerit')} onClick={() => useUI.getState().setMini(true)} className={`${base} ${hover}`}>
          <PipIcon width={15} height={15} />
        </button>
      )}
      <button type="button" aria-label={tx('Küçült')} title={tx('Küçült')} onClick={() => void windowControls.minimize()} className={`${base} ${hover}`}>
        <MinimizeIcon width={15} height={15} />
      </button>
      <button
        type="button"
        aria-label={maxed ? tx('Eski boyuta getir') : tx('Büyüt')}
        title={maxed ? tx('Eski boyuta getir') : tx('Büyüt')}
        onClick={() => void windowControls.toggleMaximize()}
        className={`${base} ${hover}`}
      >
        {maxed ? <RestoreIcon width={15} height={15} /> : <MaximizeIcon width={15} height={15} />}
      </button>
      <button
        type="button"
        aria-label={tx('Pencereyi kapat')}
        title={tx('Pencereyi kapat')}
        onClick={() => void windowControls.close()}
        className={`${base} hover:bg-[#e11d48] hover:text-white`}
      >
        <CloseIcon width={15} height={15} />
      </button>
    </div>
  );
}

/**
 * Title strip of the screens without a toolbar (setup, lock, panic screen). The window has no
 * OS frame, so without it there would be nothing to drag it by or close it with.
 */
export function TitleStrip({ light = false }: { light?: boolean }) {
  return (
    <div data-tauri-drag-region className={`flex h-9 shrink-0 items-stretch justify-end ${light ? 'bg-white' : ''}`}>
      <WindowControls light={light} />
    </div>
  );
}

/** Shown only while there is something to do with sound or video. */
function MediaButton() {
  const panel = useUI((s) => s.panel);
  const held = useHeld();
  const relevant = useUI((s) => {
    const tab = activeTab(s);
    return s.tabs.some((t) => hearing(t, held)) || (!!tab && (s.mediaPages[tab.id]?.includes(tab.url) ?? false));
  });
  if (!relevant && panel !== 'media') return null;
  return (
    <IconButton label={tx('Medya')} pressed={panel === 'media'} onClick={() => useUI.getState().setPanel(panel === 'media' ? null : 'media')}>
      <VolumeIcon width={16} height={16} />
    </IconButton>
  );
}

/** Downloads button with a count and overall progress while files are arriving. */
/** Shown only on a site where something says you already have an account. */
function AccountButton() {
  const url = useUI((s) => activeTab(s)?.url ?? '');
  const history = useUI((s) => s.vault?.data.history);
  const panel = useUI((s) => s.panel);
  const [saved, setSaved] = useState(0);

  useEffect(() => {
    let current = true;
    setSaved(0);
    if (url.startsWith('http')) {
      void bridge.passwordsForUrl(url).then(
        (m) => current && setSaved(m.length),
        () => {},
      );
    }
    return () => {
      current = false;
    };
    // The passwords panel may have added or removed one.
  }, [url, panel]);

  if (!saved && !pastSignIn(url, history ?? [])) return null;
  const label = saved ? tx('Bu sitede kayıtlı hesabınız var') : tx('Bu sitede daha önce giriş sayfası açmışsınız');
  return (
    <IconButton label={label} onClick={() => useUI.getState().setPanel('passwords')}>
      <LockIcon width={14} height={14} className={saved ? 'text-accent' : 'text-ink-faint'} />
    </IconButton>
  );
}

function DownloadsButton() {
  const downloads = useUI((s) => s.downloads);
  const shown = useUI((s) => activeTab(s)?.view === 'downloads');
  const active = downloads.filter((d) => d.state === 'active');
  const ready = downloads.filter((d) => d.state === 'ready').length;
  const known = active.filter((d) => d.total > 0);
  const total = known.reduce((n, d) => n + d.total, 0);
  const percent = total ? Math.floor((known.reduce((n, d) => n + d.received, 0) / total) * 100) : null;
  const badge = active.length ? (percent === null ? `${active.length}` : `%${percent}`) : ready ? `${ready}` : null;

  return (
    <IconButton
      label={active.length ? tx('İndirmeler: {0} sürüyor{1}', active.length, percent === null ? '' : tx(', yüzde {0}', percent)) : tx('İndirmeler')}
      hint="Ctrl+J"
      pressed={shown}
      onClick={() => useUI.getState().toggleView('downloads')}
      className={`relative ${badge ? 'px-1.5' : ''}`}
    >
      <DownloadIcon width={16} height={16} />
      {badge && (
        <span data-testid="download-badge" className={`font-mono text-[10px] ${active.length ? 'text-accent' : 'text-ink'}`}>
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

function MoreButton() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const xray = useUI((s) => s.xray);
  const dark = useUI((s) => activeTab(s)?.dark ?? false);

  const items = (): MenuItem[] => {
    const s = useUI.getState();
    return [
      { label: tx('Yer imleri'), icon: <StarIcon width={14} height={14} />, hint: 'Ctrl+B', run: () => s.setPanel('bookmarks') },
      { label: tx('Geçmiş'), icon: <ClockIcon width={14} height={14} />, hint: 'Ctrl+H', run: () => s.openHistory() },
      { label: tx('X-Ray aç/kapat'), icon: <EyeIcon width={14} height={14} />, checked: xray, separated: true, run: () => s.toggleXray() },
      { label: tx('Sayfa araçları'), icon: <ScanIcon width={14} height={14} />, run: () => s.setPanel('page') },
      { label: tx('Sayfayı özetle'), icon: <SparkIcon width={14} height={14} />, run: () => void s.summarize() },
      { label: tx('Okuma görünümü'), icon: <NoteIcon width={14} height={14} />, run: () => s.toggleReading() },
      { label: tx('Yerel yardımcı'), icon: <SparkIcon width={14} height={14} />, run: () => s.setPanel('ai') },
      { label: tx('Sayfa ajanı'), icon: <SparkIcon width={14} height={14} />, run: () => s.setPanel('agent') },
      { label: tx('Medya ve sesli dinle'), icon: <VolumeIcon width={14} height={14} />, run: () => s.setPanel('media') },
      { label: tx('Sepet'), icon: <FolderIcon width={14} height={14} />, run: () => s.setPanel('basket') },
      { label: tx('Çevrimdışı çanta'), icon: <FolderIcon width={14} height={14} />, run: () => s.setPanel('bag') },
      { label: tx('Yerel hafıza'), icon: <ClockIcon width={14} height={14} />, run: () => s.setPanel('memory') },
      { label: tx('Çalışma tuvali'), icon: <GridIcon width={14} height={14} />, run: () => s.openCanvas() },
      { label: tx('Stüdyo'), icon: <GridIcon width={14} height={14} />, run: () => s.openStudio() },
      { label: tx('Sistem Durumu'), icon: <ActivityIcon width={14} height={14} />, run: () => s.openHealth() },
      { label: tx('Takip ve makrolar'), icon: <FolderIcon width={14} height={14} />, run: () => s.setPanel('auto') },
      { label: tx('Dosya istasyonu'), icon: <PuzzleIcon width={14} height={14} />, run: () => s.setPanel('station') },
      { label: tx('Ekran görüntüsü'), icon: <ScanIcon width={14} height={14} />, run: () => void s.screenshot(false) },
      { label: tx('Komut halkası'), icon: <RingIcon width={14} height={14} />, run: () => openRing() },
      { label: tx('Gece modu (bu sekme)'), icon: <MoonIcon width={14} height={14} />, hint: 'Alt+D', checked: dark, separated: true, run: () => void s.toggleForceDark() },
      { label: tx('Alandan metin oku'), icon: <ScanIcon width={14} height={14} />, hint: 'Alt+S', run: () => void s.readArea() },
      { label: tx('QR ile aktar'), icon: <QrIcon width={14} height={14} />, hint: 'Alt+Q', run: () => void s.showQr() },
      { label: tx('Cihaz Eşitleme'), icon: <SyncIcon width={14} height={14} />, separated: true, run: () => s.setPanel('sync') },
      { label: tx('Eklentiler'), icon: <PuzzleIcon width={14} height={14} />, run: () => s.setPanel('extensions') },
      { label: tx('Ayarlar'), icon: <GearIcon width={14} height={14} />, run: () => s.openSettings() },
    ];
  };

  return (
    <>
      <IconButton
        label={tx('Diğer araçlar')}
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.right - 208, y: r.bottom + 4 });
        }}
      >
        <MoreIcon width={16} height={16} />
      </IconButton>
      {at && <Menu label={tx('Diğer araçlar')} at={at} items={items()} onClose={() => setAt(null)} />}
    </>
  );
}

/** The spaces as menu entries, with how many tabs each one holds. */
function spaceItems(): MenuItem[] {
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
function SpaceSwitcher() {
  const space = useUI((s) => s.space);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const { label, short } = spaceOf(space);
  return (
    <div data-tauri-drag-region className="flex shrink-0 items-center border-r border-line px-1">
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
        <GridIcon width={13} height={13} />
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
function AmbientChip() {
  const ambient = useUI((s) => s.ambient);
  const sunset = useUI((s) => s.sunset);
  const hidden = useUI((s) => hiddenIds(s).length);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  if (ambient === 'home' && !sunset) return null;
  const { label, hint } = ambient === 'home' ? { label: tx('Gün batımı'), hint: tx('Akşam görünümü: sıcak ton, sessiz uyarılar') } : ambientOf(ambient);
  return (
    <div data-tauri-drag-region className="flex shrink-0 items-center border-r border-line px-1">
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

/** The logo opens the quick launcher. */
function Launcher() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const items = (): MenuItem[] => {
    const s = useUI.getState();
    return [
      { label: tx('Ana sayfa'), icon: <GlobeIcon width={14} height={14} />, run: () => s.activeTabId && s.goHome(s.activeTabId) },
      { label: tx('Yeni sekme'), icon: <PlusIcon width={14} height={14} />, hint: 'Ctrl+T', run: () => s.newTab() },
      { label: tx('Gizli sekme'), icon: <EyeOffIcon width={14} height={14} />, hint: 'Ctrl+Shift+N', run: () => s.newTab({ isPrivate: true }) },
      { label: tx('Gizli Hayalet Pencere'), icon: <EyeOffIcon width={14} height={14} />, checked: s.space === 'ghost', run: () => s.switchSpace('ghost') },
      { label: tx('Çalışma alanları'), icon: <GridIcon width={14} height={14} />, separated: true, items: spaceItems() },
      { label: tx('Ortam modu'), icon: <MoonIcon width={14} height={14} />, items: ambientItems() },
      { label: tx('Mini mod'), icon: <PipIcon width={14} height={14} />, run: () => s.setMini(true) },
      { label: tx('Ayrı hesapla sekme'), icon: <UserIcon width={14} height={14} />, items: CONTAINERS.map((c) => ({ label: openLabel(c), run: () => void s.newTab({ container: c.id }) })) },
      { label: tx('Kasa ve parolalar'), icon: <KeyIcon width={14} height={14} />, separated: true, run: () => s.setPanel('passwords') },
      { label: tx('Notlar, kartlar, belgeler'), icon: <LockIcon width={14} height={14} />, run: () => s.setPanel('records') },
      { label: tx('Araçlar'), icon: <SearchIcon width={14} height={14} />, hint: 'Ctrl+K', run: () => s.setPalette(true) },
      { label: tx('Ayarlar'), icon: <GearIcon width={14} height={14} />, separated: true, run: () => s.openSettings() },
    ];
  };
  return (
    <div data-tauri-drag-region className="flex shrink-0 items-center border-r border-line px-1.5">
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
        <img src="/kuzgun-icon.svg" alt="" width={18} height={18} draggable={false} className="pointer-events-none" />
      </IconButton>
      {at && <Menu label={tx('KUZGUN başlatıcı')} at={at} items={items()} onClose={() => setAt(null)} />}
    </div>
  );
}

/** The "new version" button: in the status bar, or in the toolbar when that is hidden. */
function UpdateButton() {
  const update = useUI((s) => s.update);
  const portable = useUI((s) => s.info?.portable ?? false);
  if (!update) return null;
  return (
    <button type="button" onClick={() => void useUI.getState().installUpdate()} className="telemetry h-5 shrink-0 cursor-pointer rounded bg-accent px-2 font-semibold text-on-accent">
      {portable ? tx('v{0} YAYINDA — İNDİR', update.version) : tx('v{0} HAZIR — YÜKLE', update.version)}
    </button>
  );
}

/**
 * Frameless window chrome. Row 1: emblem, tabs, window controls (the empty part
 * drags the window). Row 2: navigation, address capsule, tools.
 * It all lives above the native page webviews, so they can never cover it.
 * Fixed height (36 + 44 + 1 = 81px): drawers start right below it.
 */
export function TopBar() {
  const tab = useUI(activeTab);
  const tabCount = useUI((s) => s.tabs.length);
  const split = useUI((s) => s.split.enabled);
  const paletteOpen = useUI((s) => s.paletteOpen);
  const themeOpen = useUI((s) => s.themeOpen);
  const pageAction = useUI((s) => s.pageAction);
  const gameMode = useUI((s) => s.pulse.active);
  const passwordsOpen = useUI((s) => s.panel === 'passwords');
  const hasPage = Boolean(tab?.url);
  const vertical = useUI((s) => !!s.vault?.data.settings.vertical_tabs);
  const statusHidden = useUI((s) => s.vault?.data.settings.show_status_bar === false);
  const siteTint = useSiteTint();

  return (
    <header className="relative z-50 shrink-0 border-b border-line bg-obsidian transition-colors duration-300" style={siteTint}>
      <div data-tauri-drag-region className="flex h-9 items-stretch border-b border-line">
        <Launcher />
        <SpaceSwitcher />
        <AmbientChip />
        {!vertical && <TabStrip />}
        <div data-tauri-drag-region className="min-w-8 flex-1" />
        <WindowControls />
      </div>

      <div className="flex h-11 items-center gap-1 bg-surface px-2">
        <div className="flex items-center" role="group" aria-label={tx('Gezinme')}>
          <IconButton label={tx('Geri')} disabled={!hasPage || !!tab?.error} onClick={() => void pageAction('back')}>
            <BackIcon width={16} height={16} />
          </IconButton>
          <IconButton label={tx('İleri')} disabled={!hasPage || !!tab?.error} onClick={() => void pageAction('forward')}>
            <ForwardIcon width={16} height={16} />
          </IconButton>
          <IconButton label={tx('Yenile')} hint="Ctrl+R" disabled={!hasPage} onClick={() => void pageAction('reload')}>
            <RefreshIcon width={16} height={16} />
          </IconButton>
        </div>

        <AddressBar />

        <StatusPill />
        {statusHidden && <UpdateButton />}

        <AccountButton />
        <MediaButton />
        <DownloadsButton />
        <IconButton
          label={tx('Parolalar')}
          pressed={passwordsOpen}
          onClick={() => useUI.getState().setPanel(passwordsOpen ? null : 'passwords')}
        >
          <KeyIcon width={16} height={16} />
        </IconButton>
        <IconButton
          label={tx('Komut paleti')}
          hint="Ctrl+K"
          pressed={paletteOpen}
          onClick={() => useUI.getState().setPalette(!paletteOpen)}
          className="px-1.5"
        >
          <SearchIcon width={15} height={15} />
          <span className="hidden lg:inline">
            <Kbd>{'Ctrl K'}</Kbd>
          </span>
        </IconButton>
        <IconButton
          label={tx('Bölünmüş görünüm')}
          pressed={split}
          disabled={tabCount < 1}
          onClick={() => useUI.getState().toggleSplit()}
        >
          <SplitIcon width={16} height={16} />
        </IconButton>
        <IconButton label={tx('Oyun Modu')} pressed={gameMode} onClick={() => void useUI.getState().toggleGameMode()}>
          <GamepadIcon width={16} height={16} />
        </IconButton>
        <IconButton label={tx('Tema Stüdyosu')} pressed={themeOpen} onClick={() => useUI.getState().setThemeOpen(true)}>
          <PaletteIcon width={16} height={16} />
        </IconButton>
        <MoreButton />
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-line" />
        <button
          type="button"
          aria-label={tx('Oturumu Temizle')}
          title={tx('Oturumu Temizle: çerezler, önbellek, indirmeler')}
          onClick={() => useUI.getState().setClearOpen(true)}
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-ghost/40 px-2 text-xs font-medium text-danger-ink hover:bg-ghost/10"
        >
          <EraserIcon width={15} height={15} />
          <span className="hidden xl:inline">{tx('Oturumu Temizle')}</span>
        </button>
        <IconButton label={tx('Kasayı kilitle')} onClick={() => void useUI.getState().lock()}>
          <LockIcon width={16} height={16} />
        </IconButton>
      </div>
    </header>
  );
}

/** 26px telemetry strip: live shield counter, tab count, shortcut hints. */
export function StatusBar() {
  const stats = useUI((s) => s.stats);
  const info = useUI((s) => s.info);
  const tabs = useUI((s) => s.tabs);
  const gameMode = useUI((s) => s.pulse.active);
  const asleep = tabs.filter((t) => t.asleep && !isLive(t)).length;
  const shieldOn = stats?.enabled !== false;

  return (
    <footer className="relative z-30 flex h-[26px] shrink-0 items-center gap-4 overflow-hidden border-t border-line bg-obsidian px-3">
      {/* First on the left: notices cover the middle of this bar. */}
      {gameMode && (
        <span role="status" className="telemetry shrink-0 rounded border border-accent/50 px-1.5 text-accent">
          {tx('GAMER PULSE AKTİF')}
        </span>
      )}
      <Telemetry blocked={stats?.blocked_total ?? 0} active />
      <span className={`telemetry flex shrink-0 items-center gap-1.5 ${shieldOn ? 'text-ink-dim' : 'text-warn'}`}>
        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${shieldOn ? 'bg-accent' : 'bg-warn'}`} />
        {shieldOn ? tx('KALKAN AKTİF') : tx('KALKAN KAPALI')}
      </span>
      <OpenWifiChip />
      <RecordingChip />
      <BridgeChip />
      <FocusChip />
      <span className="telemetry shrink-0 text-ink-faint" data-testid="tab-count">
        {tx('{0} SEKME', tabs.length)}{asleep ? tx(' • {0} UYUYOR', asleep) : ''}
      </span>
      <div className="min-w-0 flex-1" />
      <UpdateButton />
      <p className="hidden shrink-0 items-center gap-1.5 text-[11px] text-ink-faint lg:flex" aria-label={tx('Klavye kısayolları')}>
        <Kbd>{'Ctrl K'}</Kbd>{' '}{tx('Komutlar')}{' '}<Kbd>{'Ctrl T'}</Kbd>{' '}{tx('Sekme')}{' '}<Kbd>{'Ctrl L'}</Kbd>{' '}{tx('Adres')}{' '}<Kbd>{tx('Ctrl ⇧ X')}</Kbd>{' '}{tx('Panik')}
      </p>
      <span className="telemetry shrink-0 text-ink-faint">
        {info?.portable ? tx('PORTABLE • ') : ''}v{info?.version ?? ''}
      </span>
    </footer>
  );
}

/** Shown while the extra care for a network without a password is on. */
function OpenWifiChip() {
  const on = useUI(publicNetwork);
  if (!on) return null;
  return (
    <span role="status" className="telemetry shrink-0 text-warn" title={tx('Bu ağ parolasız: şifresiz sayfalar açılmadan önce sorulur, önceden bağlantı kurulmaz')}>
      {tx('AÇIK AĞ • SIKI KORUMA')}
    </span>
  );
}
