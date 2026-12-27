import { tx } from './lib/lang';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { part } from './lib/part';
import { isLive, nextSleepAt, nextSuspendAt, useUI, visibleIds, type UIState } from './store';
import { spaceTunnel } from './features/addons/tunnelRoute';
import { applyTheme } from './lib/theme';
import { isolationContainer } from './lib/workspaces';
import { useLook } from './features/workspaces/useLook';
import { PeekView } from './features/tabs/PeekView';
import { CalmBar } from './features/focus/CalmBar';
import { bridge } from './lib/bridge';
import { installSpotlight } from './lib/spotlight';
import { drawerWidth } from './components/DrawerEdge';
import { TabStrip } from './components/TabStrip';
import { BookmarksDrawer } from './components/BookmarksDrawer';
import { StatusBar, TitleStrip, TopBar } from './components/Chrome';
import { ClearSessionDialog } from './components/ClearSessionDialog';
import { CommandPalette } from './components/PalettePopup';
import { GhostDecoy } from './components/GhostDecoy';

import { RadialCommandRing } from './components/RadialCommandRing';
import { SplitViewManager } from './components/SplitViewManager';
import { Dock } from './components/Dock';
import { SweepDialog } from './components/SweepDialog';
import { TabSwitcher } from './components/TabSwitcher';
import { TabOverview } from './components/TabOverview';
import { thumbs } from './lib/thumbs';
import { MiniBar } from './components/MiniBar';
import { sunsetState } from './lib/ambient';
import { dockPaneId } from './lib/dock';
import { SummaryPanel } from './components/SummaryPanel';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { UnlockScreen } from './components/UnlockScreen';
import { XRayOverlay } from './components/XRayOverlay';
import { Drawer, Modal, Toast } from './components/ui';
import { ModuleBoundary } from './components/ModuleBoundary';
import { ClipboardCapsule } from './features/clipboard/ClipboardCapsule';
import { UpdateCard } from './features/updates/UpdateCard';
import { ClosingDialog } from './features/closing/ClosingDialog';
import { panes, usePaneSuspend, type PaneTab } from './lib/panes';
import { popup } from './lib/popup';
import { useShortcuts } from './features/keyboard/useShortcuts';

const TOAST_MS = 4000;
/** A notice that offers something stays long enough to be reached. */
const OFFER_MS = 9000;
const ToolDialogs = part(() => import('./components/ToolDialogs'));
const OnboardingWizard = part(async () => ({ default: (await import('./features/onboarding/OnboardingWizard')).OnboardingWizard }));
const MarketStrip = part(() => import('./features/addons/MarketStrip'), () => <div className="h-6 shrink-0" />);
const PasswordsDrawer = part(() => import('./components/PasswordsDrawer'));
const RecordsDrawer = part(() => import('./components/RecordsDrawer'));
const SyncDrawer = part(() => import('./components/SyncDrawer'));
const ExtensionsDrawer = part(() => import('./components/ExtensionsDrawer'));
const AddonsDrawer = part(() => import('./features/addons/AddonsDrawer'));
const PageToolsDrawer = part(() => import('./components/PageToolsDrawer'));
const AiDrawer = part(() => import('./components/AiDrawer'));
const MediaDrawer = part(() => import('./components/MediaDrawer'));
const StationDrawer = part(() => import('./components/StationDrawer'));
const BasketDrawer = part(() => import('./components/BasketDrawer'));
const SessionsDrawer = part(() => import('./features/sessions/SessionsDrawer'));
const BagDrawer = part(() => import('./components/BagDrawer'));
const MemoryDrawer = part(() => import('./features/memory/MemoryDrawer'));
const AgentDrawer = part(() => import('./features/agent/AgentDrawer'));
const AutomationDrawer = part(() => import('./components/AutomationDrawer'));

function NativeRequired() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <img src="/kuzgun-icon.svg" alt="" width={56} height={56} />
      <h1 className="text-lg font-semibold tracking-[0.18em]">{tx('KUZGUN')}</h1>
      <p className="max-w-md text-[13px] text-ink-dim">
        {tx('Bu arayüz yalnız KUZGUN masaüstü uygulamasında çalışır; kasa ve Kalkan oradadır. Lütfen uygulamayı açın.')}
      </p>
    </main>
  );
}

/** Tell the shell which tabs exist. Locked or ghosted ⇒ none: every page webview is closed. */
function PaneBindings() {
  const previous = useRef<PaneTab[]>([]);
  useEffect(() => panes.onSyncFailure(() => {
    useUI.getState().showToast(tx('Sayfa görüntülenemedi. Sekmeyi yeniden yükleyin.'));
  }), []);
  const tabs = useUI((s) => s.tabs);
  const phase = useUI((s) => s.phase);
  const ghost = useUI((s) => s.ghost);
  const dock = useUI((s) => s.dockLive);
  const cards = useUI((s) => s.canvasPages);
  // Everything shown in a tunnelled work space goes through its tunnel.
  const around = useUI(spaceTunnel);
  // A work space that keeps its sign-ins apart opens its tabs in a container of its own.
  const apart = useUI((s) => (s.vault ? isolationContainer(s.vault.data.settings, s.space) : ''));
  const space = useUI((s) => s.space);
  const peek = useUI((s) => s.peek);
  const small = useUI((s) => s.small);
  const live = phase === 'unlocked' && !ghost;
  useEffect(() => {
    if (!live) {
      previous.current = [];
      panes.setTabs([]);
      return;
    }
    // A sleeping or blocked tab sends no address: its webview is discarded.
    const pages = tabs.map((t) => ({ id: t.id, url: isLive(t) ? t.url : '', isPrivate: t.isPrivate, container: t.container || (t.isPrivate ? undefined : apart) || undefined, tunnel: t.tunnel || around, space: t.isPrivate ? undefined : space, kept: t.kept }));
    // Pinned apps the user opened keep their page until they are unpinned.
    const apps = dock.map((url) => ({ id: dockPaneId(url), url, isPrivate: false, tunnel: around }));
    const boards = cards.map((c) => ({ ...c, isPrivate: false, tunnel: around }));
    // Titles, loading progress and audio do not change native page ownership.
    const above = peek ? [{ id: peek.id, url: peek.url, isPrivate: peek.isPrivate, container: peek.container || (peek.isPrivate ? undefined : apart) || undefined, tunnel: peek.tunnel || around, space: peek.isPrivate ? undefined : space }] : [];
    const aside = small ? [{ id: small.id, url: small.failed ? '' : small.url, isPrivate: false, container: apart || undefined, tunnel: around, space }] : [];
    const next: PaneTab[] = [...pages, ...apps, ...boards, ...above, ...aside];
    const last = previous.current;
    if (last.length === next.length && next.every((page, i) => {
      const old = last[i]!;
      return old.id === page.id && old.url === page.url && old.isPrivate === page.isPrivate &&
        old.container === page.container && old.tunnel === page.tunnel && old.space === page.space && old.kept === page.kept;
    })) return;
    previous.current = next;
    panes.setTabs(previous.current);
  }, [tabs, dock, cards, peek, small, around, apart, space, live]);
  return null;
}

/** The look of the work space that is open, for as long as it is. */
function useWorkspaceLook() {
  const theme = useLook();
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);
}

/** One timer for the next tab that becomes due, instead of polling. */
function useMemorySaver() {
  const at = useUI(nextSleepAt);
  useEffect(() => {
    if (at === null) return;
    const id = window.setTimeout(() => void useUI.getState().sleepIdleTabs(), Math.max(1000, at - Date.now() + 250));
    return () => window.clearTimeout(id);
  }, [at]);
}

/** On battery background pages rest sooner. The engine tells when the plug goes in or out. */
function useBattery() {
  useEffect(() => {
    let battery: { charging: boolean; addEventListener: Document['addEventListener']; removeEventListener: Document['removeEventListener'] } | null = null;
    let alive = true;
    const tell = () => useUI.getState().setOnBattery(!!battery && !battery.charging);
    const ask = (navigator as { getBattery?: () => Promise<NonNullable<typeof battery>> }).getBattery;
    void ask?.call(navigator).then((b) => {
      if (!alive) return;
      battery = b;
      b.addEventListener('chargingchange', tell);
      tell();
    }, () => {});
    return () => {
      alive = false;
      battery?.removeEventListener('chargingchange', tell);
    };
  }, []);
}

/** After a change of tabs, one look at what the pages left behind use (only if asked for). */
function useHeavyAlert() {
  const tab = useUI((s) => (s.phase === 'unlocked' && s.vault?.data.settings.heavy_alert ? s.activeTabId : null));
  useEffect(() => {
    if (!tab) return;
    const id = window.setTimeout(() => void useUI.getState().lookForHeavy(), 15_000);
    return () => window.clearTimeout(id);
  }, [tab]);
}

/** Picture the tab in front once it has settled, for the Ctrl+Tab grid. */
function useThumbnails() {
  const key = useUI((s) => {
    const t = s.tabs.find((x) => x.id === s.activeTabId);
    return t && isLive(t) && !t.isPrivate && !t.error ? `${t.id} ${t.url} ${t.title}` : '';
  });
  useEffect(() => {
    if (!key) return;
    const id = window.setTimeout(() => void thumbs.capture(key.slice(0, key.indexOf(' '))), 1500);
    return () => window.clearTimeout(id);
  }, [key]);
}

/** The evening look, switched by one timer at the next boundary (and checked on return). */
function useSunset() {
  const time = useUI((s) => (s.phase === 'unlocked' ? (s.vault?.data.settings.sunset_at ?? '') : ''));
  useEffect(() => {
    let timer: number | undefined;
    const check = () => {
      window.clearTimeout(timer);
      const state = sunsetState(time, new Date());
      useUI.getState().setSunset(!!state?.on);
      if (state) timer = window.setTimeout(check, Math.max(1000, state.next.getTime() - Date.now() + 250));
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', check);
    };
  }, [time]);
}

/** One timer for the next hidden page that is due to be frozen. */
function useSuspender() {
  const at = useUI(nextSuspendAt);
  useEffect(() => {
    if (at === null) return;
    const id = window.setTimeout(() => void useUI.getState().suspendIdleTabs(), Math.max(1000, at - Date.now() + 250));
    return () => window.clearTimeout(id);
  }, [at]);
}

/** One timer for the next snoozed tab or countdown, instead of polling. */
function useDueTimers() {
  const wake = useUI((s) => s.vault?.data.snoozed.reduce<number | null>((min, t) => (min === null ? t.wake_ms : Math.min(min, t.wake_ms)), null) ?? null);
  const alarm = useUI((s) =>
    // Countdowns keep running in spaces that are not on screen.
    [...s.tabs, ...Object.values(s.parked).flatMap((p) => p.tabs)].reduce<number | null>(
      (min, t) => (t.alarmAt === null ? min : min === null ? t.alarmAt : Math.min(min, t.alarmAt)),
      null,
    ),
  );
  useEffect(() => {
    if (wake === null) return;
    // Longer waits than the timer can hold simply re-arm.
    const id = window.setTimeout(() => void useUI.getState().wakeSnoozed(), Math.min(2 ** 31 - 1, Math.max(0, wake - Date.now() + 250)));
    return () => window.clearTimeout(id);
  }, [wake]);
  const back = useUI((s) => Object.values(s.shieldPauses).reduce<number | null>((min, t) => (min === null ? t : Math.min(min, t)), null));
  useEffect(() => {
    if (back === null) return;
    const id = window.setTimeout(() => {
      useUI.setState((s) => ({ shieldPauses: Object.fromEntries(Object.entries(s.shieldPauses).filter(([, until]) => until > Date.now())) }));
    }, Math.max(0, back - Date.now() + 50));
    return () => window.clearTimeout(id);
  }, [back]);
  useEffect(() => {
    if (alarm === null) return;
    const id = window.setTimeout(() => useUI.getState().fireAlarms(), Math.max(0, alarm - Date.now()));
    return () => window.clearTimeout(id);
  }, [alarm]);
}

/** Keep the window out of screen captures while secrets or a private page are on it. */
function useCaptureGuard() {
  const wanted = useUI(
    (s) =>
      s.phase === 'unlocked' &&
      !s.ghost &&
      !!s.vault?.data.settings.capture_guard &&
      (s.panel === 'passwords' || s.panel === 'records' || visibleIds(s).some((id) => s.tabs.find((t) => t.id === id)?.isPrivate)),
  );
  const applied = useRef(false);
  useEffect(() => {
    if (wanted === applied.current) return;
    applied.current = wanted;
    void bridge.windowCaptureGuard(wanted).catch(() => {});
  }, [wanted]);
}

/** Where a dragged tab can be dropped to show it beside another one. */
function DropZones() {
  const dragging = useUI((s) => s.dragTab);
  const [over, setOver] = useState<'left' | 'right' | null>(null);
  useEffect(() => setOver(null), [dragging]);
  if (!dragging) return null;
  return (
    <div className="absolute inset-0 z-30 flex gap-2 p-2" data-testid="drop-zones">
      {(['left', 'right'] as const).map((side) => (
        <div
          key={side}
          data-side={side}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(side);
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => {
            e.preventDefault();
            useUI.getState().splitWith(dragging, side);
            useUI.getState().setDragTab(null);
          }}
          className={`flex flex-1 items-center justify-center rounded-lg border-2 border-dashed text-[13px] ${
            over === side ? 'border-accent bg-accent/10 text-ink' : 'border-line-strong text-ink-dim'
          }`}
        >
          {side === 'left' ? tx('Solda aç') : tx('Sağda aç')}
        </div>
      ))}
    </div>
  );
}

/**
 * Native page webviews paint above all HTML, so anything drawn over the content
 * area hides them while it is open. (Menus, the ring, the shield card and the
 * address suggestions do this from inside their own components.)
 */
function Overlays() {
  const theme = useUI((s) => s.themeOpen);
  const panel = useUI((s) => s.panel);
  const dragging = useUI((s) => s.dragTab !== null);
  const palette = useUI((s) => s.paletteOpen);
  const clear = useUI((s) => s.clearOpen);
  const tool = useUI((s) => s.tool);
  usePaneSuspend(tool !== null, 'tool');
  usePaneSuspend(theme, 'theme');
  // A side panel does not hide the pages: the page area shrinks beside it.
  usePaneSuspend(dragging, 'drag');
  // In the desktop shell the palette is a window of its own and hides nothing.
  usePaneSuspend(palette && !popup.available(), 'palette');
  usePaneSuspend(clear, 'clear');
  const sweeping = useUI((s) => s.sweeping);

  return (
    <>
      <XRayOverlay />
      {sweeping && <SweepDialog keep={sweeping} />}
      <TabSwitcher />
      <TabOverview />
      <ThemeStudioModal />
      <ModuleBoundary
        key={panel ?? 'none'}
        frame={(card) => (
          <Drawer title={tx('Modül durdu')} onClose={() => useUI.getState().setPanel(null)}>
            {card}
          </Drawer>
        )}
      >
      {panel === 'summary' && <SummaryPanel />}
      {panel === 'bookmarks' && <BookmarksDrawer />}

        {panel === 'passwords' && <PasswordsDrawer />}
        {panel === 'records' && <RecordsDrawer />}
        {panel === 'sync' && <SyncDrawer />}
        {panel === 'extensions' && <ExtensionsDrawer />}
        {panel === 'addons' && <AddonsDrawer />}
        {panel === 'page' && <PageToolsDrawer />}
        {panel === 'ai' && <AiDrawer />}
        {panel === 'media' && <MediaDrawer />}
        {panel === 'station' && <StationDrawer />}
        {panel === 'basket' && <BasketDrawer />}
        {panel === 'sessions' && <SessionsDrawer />}
        {panel === 'bag' && <BagDrawer />}
        {panel === 'memory' && <MemoryDrawer />}
        {panel === 'agent' && <AgentDrawer />}
        {panel === 'auto' && <AutomationDrawer />}
      </ModuleBoundary>
      {palette && <CommandPalette />}
      {clear && <ClearSessionDialog />}
      {tool && (
        <ModuleBoundary
          frame={(card) => (
            <Modal title={tx('Modül durdu')} onClose={() => useUI.getState().openTool(null)}>
              {card}
            </Modal>
          )}
        >
            <ToolDialogs tool={tool} />
        </ModuleBoundary>
      )}
    </>
  );
}

/** Whether a native page is on screen, over which nothing of ours can be drawn. */
const pageShown = (s: UIState) => visibleIds(s).some((id) => s.tabs.some((t) => t.id === id && isLive(t)));

function Browser() {
  useMemorySaver();
  useSuspender();
  useBattery();
  useHeavyAlert();
  useThumbnails();
  useSunset();
  useDueTimers();
  const panel = useUI((s) => s.panel !== null || s.xray);
  const vertical = useUI((s) => !!s.vault?.data.settings.vertical_tabs);
  // A page that went full screen has the window to itself; the interface comes back when it leaves.
  const full = useUI((s) => s.fullscreen !== null);
  // Only the page, by the user's wish: the bar that is left says where it is, and what is going on.
  const calm = useUI((s) => s.calm);
  const bare = full || calm;
  // Without it the top bar says what must be seen: a recording, a bridge, an open network, a focus session.
  const showStatus = useUI((s) => s.vault?.data.settings.show_status_bar !== false) && !calm;
  const noticeOnly = useUI((s) => !showStatus && !!s.toast && pageShown(s));
  const widths = useWidths();
  const market = useUI((s) => !!s.vault?.data.addons?.strip && s.vault.data.addons.on.includes('market'));
  useEffect(() => {
    // First fill; after that the shell pushes changes (nothing polls while idle).
    void useUI.getState().pollShield();
    void useUI.getState().refreshDownloads();
    void useUI.getState().wakeSnoozed();
    void useUI.getState().openHanded();
  }, []);

  return (
    <div className="flex h-full flex-col" data-testid="browser" style={{ '--kz-status': showStatus ? '26px' : '0px', ...widths } as CSSProperties}>
      {!full && (calm ? <CalmBar /> : <TopBar />)}
      {!full && <UpdateCard />}
      {!bare && <ClipboardCapsule />}
      <div className="flex min-h-0 flex-1">
        {vertical && !bare && <TabStrip vertical />}
        {!bare && <Dock />}
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col" style={panel ? { marginRight: 'var(--kz-drawer)' } : undefined}>
          <SplitViewManager />
          <DropZones />
          <PeekView />
        </main>
      </div>
      {market && !bare && (
          <MarketStrip />
      )}
      {showStatus && !full && <StatusBar />}
      {/* Over a native page a notice needs a strip of its own for as long as it stands; our own pages lie under it. */}
      {noticeOnly && !full && <div className="h-[26px] shrink-0" />}
      <Overlays />
    </div>
  );
}

/** How wide the user wants tabs, the tab rail and the side panels. */
function useWidths() {
  const tab = useUI((s) => s.vault?.data.settings.tab_width);
  const rail = useUI((s) => s.vault?.data.settings.rail_width);
  const panel = useUI((s) => s.vault?.data.settings.panel_width);
  return { ...(tab ? { '--kz-tab': `${tab}px` } : {}), ...(rail ? { '--kz-rail': `${rail}px` } : {}), ...(panel ? { '--kz-drawer': drawerWidth(panel) } : {}) };
}

/** A full screen below the window's own title strip, or, with `over`, behind it: a picture reaches the edge. */
function Framed({ light = false, over = false, children }: { light?: boolean; over?: boolean; children: ReactNode }) {
  return (
    <div className="relative flex h-full flex-col">
      <div className={over ? 'absolute inset-x-0 top-0 z-20' : 'contents'}>
        <TitleStrip light={light} />
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

export default function App() {
  const phase = useUI((s) => s.phase);
  const welcome = useUI((s) => s.welcome);
  const ghost = useUI((s) => s.ghost);
  const toast = useUI((s) => s.toast);
  const offer = useUI((s) => s.offer);
  const showToast = useUI((s) => s.showToast);
  const boot = useUI((s) => s.boot);

  useShortcuts();
  useWorkspaceLook();
  useCaptureGuard();
  const gameMode = useUI((s) => s.pulse.active);

  const contrast = useUI((s) => !!s.vault?.data.settings.high_contrast);
  useEffect(() => installSpotlight(), []);
  useEffect(() => {
    document.documentElement.dataset.effects = gameMode ? 'off' : 'on';
  }, [gameMode]);
  useEffect(() => {
    document.documentElement.dataset.contrast = contrast ? 'high' : '';
  }, [contrast]);
  // A file dropped on the interface must not replace it.
  useEffect(() => {
    const stop = (e: DragEvent) => e.dataTransfer?.types.includes('Files') && e.preventDefault();
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => showToast(null), offer?.text === toast ? OFFER_MS : TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast, offer, showToast]);

  const mini = useUI((s) => s.mini);
  const floating = useUI((s) => s.phase !== 'unlocked' || ((s.vault?.data.settings.show_status_bar === false || s.calm) && !pageShown(s)));
  const lang = useUI((s) => s.lang);
  // The panic screen only disguises an unlocked browser; other phases keep their own screens.
  const showDecoy = ghost && phase === 'unlocked';

  return (
    <div className={`h-full ${showDecoy ? 'ghost-mode' : ''}`}>
      <PaneBindings />
      {/* A new key repaints every text when the language changes. */}
      <div key={`${showDecoy ? 'decoy' : phase}-${lang}`} className="kz-fade h-full">
        {showDecoy ? (
          <Framed light>
            <GhostDecoy />
          </Framed>
        ) : phase === 'unlocked' && !welcome ? (
          <Browser />
        ) : (
          <Framed over={phase !== 'booting' && phase !== 'native_required'}>
            {phase === 'booting' ? (
              <div className="flex h-full items-center justify-center">
                <p className="telemetry text-ink-dim" role="status">
                  {tx('KUZGUN başlatılıyor…')}
                </p>
              </div>
            ) : phase === 'native_required' ? (
              <NativeRequired />
            ) : phase === 'onboarding' || welcome ? (
              <ModuleBoundary>
                  <OnboardingWizard />
              </ModuleBoundary>
            ) : (
              <UnlockScreen />
            )}
          </Framed>
        )}
      </div>
      {!showDecoy && phase === 'unlocked' && !welcome && <RadialCommandRing />}
      {!showDecoy && phase === 'unlocked' && !welcome && mini && <MiniBar />}
      {!showDecoy && <ClosingDialog />}
      {!showDecoy && <Toast floating={floating} message={toast} action={offer?.text === toast ? offer : null} onClose={() => showToast(null)} />}
    </div>
  );
}
