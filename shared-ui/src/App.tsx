import { tx } from './lib/lang';
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { isLive, nextSleepAt, nextSuspendAt, useUI, visibleIds } from './store';
import { spaceTunnel } from './features/addons/tunnelRoute';
import { applyTheme } from './lib/theme';
import { accentFor, isolationContainer } from './lib/workspaces';
import { bridge } from './lib/bridge';
import { installSpotlight } from './lib/spotlight';
import { TabStrip } from './components/TabStrip';
import { BookmarksDrawer } from './components/BookmarksDrawer';
import { StatusBar, TitleStrip, TopBar } from './components/Chrome';
import { useRecording } from './features/studio/capture';
import { useMesh } from './features/mesh/state';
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
import { TAGLINE } from './i18n';
import { panes, usePaneSuspend } from './lib/panes';
import { popup } from './lib/popup';
import { useShortcuts } from './features/keyboard/useShortcuts';

const TOAST_MS = 4000;
const ToolDialogs = lazy(() => import('./components/ToolDialogs'));
const OnboardingWizard = lazy(() => import('./features/onboarding/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard })));
const MarketStrip = lazy(() => import('./features/addons/MarketStrip'));
const PasswordsDrawer = lazy(() => import('./components/PasswordsDrawer'));
const RecordsDrawer = lazy(() => import('./components/RecordsDrawer'));
const SyncDrawer = lazy(() => import('./components/SyncDrawer'));
const ExtensionsDrawer = lazy(() => import('./components/ExtensionsDrawer'));
const AddonsDrawer = lazy(() => import('./features/addons/AddonsDrawer'));
const PageToolsDrawer = lazy(() => import('./components/PageToolsDrawer'));
const AiDrawer = lazy(() => import('./components/AiDrawer'));
const MediaDrawer = lazy(() => import('./components/MediaDrawer'));
const StationDrawer = lazy(() => import('./components/StationDrawer'));
const BasketDrawer = lazy(() => import('./components/BasketDrawer'));
const BagDrawer = lazy(() => import('./components/BagDrawer'));
const MemoryDrawer = lazy(() => import('./features/memory/MemoryDrawer'));
const AgentDrawer = lazy(() => import('./features/agent/AgentDrawer'));
const AutomationDrawer = lazy(() => import('./components/AutomationDrawer'));

function NativeRequired() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <img src="/kuzgun-icon.svg" alt="" width={56} height={56} />
      <h1 className="text-lg font-semibold tracking-[0.18em]">{tx('KUZGUN')}</h1>
      <p className="max-w-md text-[13px] text-ink-dim">
        {tx('Bu arayüz yalnız KUZGUN masaüstü uygulamasında çalışır; kasa ve Kalkan oradadır. Lütfen uygulamayı açın.')}
      </p>
      <p className="telemetry text-ink-faint">{tx(TAGLINE)}</p>
    </main>
  );
}

/** Tell the shell which tabs exist. Locked or ghosted ⇒ none: every page webview is closed. */
function usePaneTabs() {
  const tabs = useUI((s) => s.tabs);
  const phase = useUI((s) => s.phase);
  const ghost = useUI((s) => s.ghost);
  const dock = useUI((s) => s.dockLive);
  const cards = useUI((s) => s.canvasPages);
  // Everything shown in a tunnelled work space goes through its tunnel.
  const around = useUI(spaceTunnel);
  // A work space that keeps its sign-ins apart opens its tabs in a container of its own.
  const apart = useUI((s) => (s.vault ? isolationContainer(s.vault.data.settings, s.space) : ''));
  const live = phase === 'unlocked' && !ghost;
  useEffect(() => {
    // A sleeping or blocked tab sends no address: its webview is discarded.
    const pages = tabs.map((t) => ({ id: t.id, url: isLive(t) ? t.url : '', isPrivate: t.isPrivate, container: t.container || (t.isPrivate ? undefined : apart) || undefined, tunnel: t.tunnel || around, kept: t.kept }));
    // Pinned apps the user opened keep their page until they are unpinned.
    const apps = dock.map((url) => ({ id: dockPaneId(url), url, isPrivate: false, tunnel: around }));
    const boards = cards.map((c) => ({ ...c, isPrivate: false, tunnel: around }));
    panes.setTabs(live ? [...pages, ...apps, ...boards] : []);
  }, [tabs, dock, cards, around, apart, live]);
}

/** The colour of the work space that is open, for as long as it is. */
function useWorkspaceAccent() {
  const accent = useUI((s) => (s.vault ? accentFor(s.vault.data.settings, s.space, s.vault.data.theme.accent) : null));
  const theme = useUI((s) => s.vault?.data.theme);
  useEffect(() => {
    if (theme && accent) applyTheme({ ...theme, accent });
  }, [theme, accent]);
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
  const xray = useUI((s) => s.xray);
  const theme = useUI((s) => s.themeOpen);
  const panel = useUI((s) => s.panel);
  const dragging = useUI((s) => s.dragTab !== null);
  const palette = useUI((s) => s.paletteOpen);
  const clear = useUI((s) => s.clearOpen);
  const tool = useUI((s) => s.tool);
  usePaneSuspend(tool !== null, 'tool');
  usePaneSuspend(xray, 'xray');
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

      <Suspense fallback={null}>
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
        {panel === 'bag' && <BagDrawer />}
        {panel === 'memory' && <MemoryDrawer />}
        {panel === 'agent' && <AgentDrawer />}
        {panel === 'auto' && <AutomationDrawer />}
      </Suspense>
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
          <Suspense fallback={null}>
            <ToolDialogs tool={tool} />
          </Suspense>
        </ModuleBoundary>
      )}
    </>
  );
}

function Browser() {
  useMemorySaver();
  useSuspender();
  useThumbnails();
  useSunset();
  useDueTimers();
  const panel = useUI((s) => s.panel);
  const vertical = useUI((s) => !!s.vault?.data.settings.vertical_tabs);
  // A page that went full screen has the window to itself; the interface comes back when it leaves.
  const full = useUI((s) => s.fullscreen !== null);
  // While the screen is recorded the bar stays, hidden or not: it says so.
  const recording = useRecording((s) => s.since !== null);
  const bridged = useMesh((s) => s.state === 'connected');
  const showStatus = useUI((s) => s.vault?.data.settings.show_status_bar !== false) || recording || bridged;
  const noticeOnly = useUI((s) => !showStatus && !!s.toast);
  const market = useUI((s) => !!s.vault?.data.addons?.strip && s.vault.data.addons.on.includes('market'));
  useEffect(() => {
    // First fill; after that the shell pushes changes (nothing polls while idle).
    void useUI.getState().pollShield();
    void useUI.getState().refreshDownloads();
    void useUI.getState().wakeSnoozed();
    void useUI.getState().openHanded();
  }, []);

  return (
    <div className="flex h-full flex-col" data-testid="browser" style={{ '--kz-status': showStatus ? '26px' : '0px' } as CSSProperties}>
      {!full && <TopBar />}
      {!full && <UpdateCard />}
      {!full && <ClipboardCapsule />}
      <div className="flex min-h-0 flex-1">
        {vertical && !full && <TabStrip vertical />}
        {!full && <Dock />}
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col" style={panel ? { marginRight: 'var(--kz-drawer)' } : undefined}>
          <SplitViewManager />
          <DropZones />
        </main>
      </div>
      {market && !full && (
        <Suspense fallback={<div className="h-6 shrink-0" />}>
          <MarketStrip />
        </Suspense>
      )}
      {showStatus && !full && <StatusBar />}
      {/* Notices need a strip of their own: native pages would cover them. */}
      {noticeOnly && !full && <div className="h-[26px] shrink-0" />}
      <Overlays />
    </div>
  );
}

/** A full screen below the window's own title strip. */
function Framed({ light = false, children }: { light?: boolean; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <TitleStrip light={light} />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

export default function App() {
  const phase = useUI((s) => s.phase);
  const welcome = useUI((s) => s.welcome);
  const ghost = useUI((s) => s.ghost);
  const toast = useUI((s) => s.toast);
  const showToast = useUI((s) => s.showToast);
  const boot = useUI((s) => s.boot);

  useShortcuts();
  usePaneTabs();
  useWorkspaceAccent();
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
    const id = window.setTimeout(() => showToast(null), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast, showToast]);

  const mini = useUI((s) => s.mini);
  const lang = useUI((s) => s.lang);
  // The panic screen only disguises an unlocked browser; other phases keep their own screens.
  const showDecoy = ghost && phase === 'unlocked';

  return (
    <div className={`h-full ${showDecoy ? 'ghost-mode' : ''}`}>
      {/* A new key repaints every text when the language changes. */}
      <div key={`${showDecoy ? 'decoy' : phase}-${lang}`} className="kz-fade h-full">
        {showDecoy ? (
          <Framed light>
            <GhostDecoy />
          </Framed>
        ) : phase === 'unlocked' && !welcome ? (
          <Browser />
        ) : (
          <Framed>
            {phase === 'booting' ? (
              <div className="flex h-full items-center justify-center">
                <p className="telemetry text-ink-dim" role="status">
                  {tx('KUZGUN BAŞLATILIYOR…')}
                </p>
              </div>
            ) : phase === 'native_required' ? (
              <NativeRequired />
            ) : phase === 'onboarding' || welcome ? (
              <ModuleBoundary>
                <Suspense fallback={null}>
                  <OnboardingWizard />
                </Suspense>
              </ModuleBoundary>
            ) : (
              <UnlockScreen />
            )}
          </Framed>
        )}
      </div>
      {!showDecoy && phase === 'unlocked' && !welcome && <RadialCommandRing />}
      {!showDecoy && phase === 'unlocked' && !welcome && mini && <MiniBar />}
      {!showDecoy && <Toast message={toast} onClose={() => showToast(null)} />}
    </div>
  );
}
