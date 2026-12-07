import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { isLive, nextSleepAt, useUI } from './store';
import { BookmarksDrawer } from './components/BookmarksDrawer';
import { StatusBar, TitleStrip, TopBar } from './components/Chrome';
import { ClearSessionDialog } from './components/ClearSessionDialog';
import { CommandPalette } from './components/CommandPalette';
import { DownloadsDrawer } from './components/DownloadsDrawer';
import { GhostDecoy } from './components/GhostDecoy';
import { HistoryDrawer } from './components/HistoryDrawer';
import { OnboardingWizard } from './components/OnboardingWizard';
import { RadialCommandRing } from './components/RadialCommandRing';
import { SettingsDrawer } from './components/SettingsDrawer';
import { SplitViewManager } from './components/SplitViewManager';
import { SummaryPanel } from './components/SummaryPanel';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { UnlockScreen } from './components/UnlockScreen';
import { XRayOverlay } from './components/XRayOverlay';
import { Toast } from './components/ui';
import { TAGLINE } from './i18n';
import { panes, usePaneSuspend } from './lib/panes';
import { shortcutFor } from './lib/shortcuts';

const TOAST_MS = 4000;
const ToolDialogs = lazy(() => import('./components/ToolDialogs'));
const PasswordsDrawer = lazy(() => import('./components/PasswordsDrawer'));
const SyncDrawer = lazy(() => import('./components/SyncDrawer'));
const ExtensionsDrawer = lazy(() => import('./components/ExtensionsDrawer'));

function NativeRequired() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <img src="/kuzgun-icon.svg" alt="" width={56} height={56} />
      <h1 className="text-lg font-semibold tracking-[0.18em]">KUZGUN</h1>
      <p className="max-w-md text-[13px] text-ink-dim">
        Bu arayüz yalnızca KUZGUN masaüstü uygulamasının içinde çalışır; kasa ve Kalkan cihazınızdaki yerel çekirdekte
        yaşar. Lütfen uygulamayı başlatın.
      </p>
      <p className="telemetry text-ink-faint">{TAGLINE}</p>
    </main>
  );
}

/**
 * Browser shortcuts while the UI has the keyboard (pages handle their own, see
 * shortcuts.rs). Always cancels the engine default: F5 must never reload the shell.
 */
function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = shortcutFor(e);
      if (!action) return;
      e.preventDefault();
      if (e.repeat && action !== 'next_tab' && action !== 'prev_tab') return;
      useUI.getState().runShortcut(action);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

/** Tell the shell which tabs exist. Locked or ghosted ⇒ none: every page webview is closed. */
function usePaneTabs() {
  const tabs = useUI((s) => s.tabs);
  const phase = useUI((s) => s.phase);
  const ghost = useUI((s) => s.ghost);
  const live = phase === 'unlocked' && !ghost;
  useEffect(() => {
    // A sleeping or blocked tab sends no address: its webview is discarded.
    panes.setTabs(live ? tabs.map((t) => ({ id: t.id, url: isLive(t) ? t.url : '', isPrivate: t.isPrivate })) : []);
  }, [tabs, live]);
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

/**
 * Native page webviews paint above all HTML, so anything drawn over the content
 * area hides them while it is open. (Menus, the ring, the shield card and the
 * address suggestions do this from inside their own components.)
 */
function Overlays() {
  const xray = useUI((s) => s.xray);
  const theme = useUI((s) => s.themeOpen);
  const summary = useUI((s) => s.summary.status !== 'idle');
  const panel = useUI((s) => s.panel);
  const palette = useUI((s) => s.paletteOpen);
  const clear = useUI((s) => s.clearOpen);
  const tool = useUI((s) => s.tool);
  usePaneSuspend(tool !== null, 'tool');
  usePaneSuspend(xray, 'xray');
  usePaneSuspend(theme, 'theme');
  usePaneSuspend(summary, 'summary');
  usePaneSuspend(panel !== null, 'panel');
  usePaneSuspend(palette, 'palette');
  usePaneSuspend(clear, 'clear');

  return (
    <>
      <XRayOverlay />
      <SummaryPanel />
      <ThemeStudioModal />
      {panel === 'bookmarks' && <BookmarksDrawer />}
      {panel === 'history' && <HistoryDrawer />}
      {panel === 'downloads' && <DownloadsDrawer />}
      {panel === 'settings' && <SettingsDrawer />}
      <Suspense fallback={null}>
        {panel === 'passwords' && <PasswordsDrawer />}
        {panel === 'sync' && <SyncDrawer />}
        {panel === 'extensions' && <ExtensionsDrawer />}
      </Suspense>
      {palette && <CommandPalette />}
      {clear && <ClearSessionDialog />}
      {tool && (
        <Suspense fallback={null}>
          <ToolDialogs tool={tool} />
        </Suspense>
      )}
    </>
  );
}

function Browser() {
  useMemorySaver();
  useEffect(() => {
    // First fill; after that the shell pushes changes (nothing polls while idle).
    void useUI.getState().pollShield();
    void useUI.getState().refreshDownloads();
  }, []);

  return (
    <div className="flex h-full flex-col" data-testid="browser">
      <TopBar />
      <main className="flex min-h-0 flex-1 flex-col">
        <SplitViewManager />
      </main>
      <StatusBar />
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
  const ghost = useUI((s) => s.ghost);
  const toast = useUI((s) => s.toast);
  const showToast = useUI((s) => s.showToast);
  const boot = useUI((s) => s.boot);

  useShortcuts();
  usePaneTabs();

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => showToast(null), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast, showToast]);

  // The panic screen only disguises an unlocked browser; other phases keep their own screens.
  const showDecoy = ghost && phase === 'unlocked';

  return (
    <div className={`h-full ${showDecoy ? 'ghost-mode' : ''}`}>
      <div key={showDecoy ? 'decoy' : phase} className="kz-fade h-full">
        {showDecoy ? (
          <Framed light>
            <GhostDecoy />
          </Framed>
        ) : phase === 'unlocked' ? (
          <Browser />
        ) : (
          <Framed>
            {phase === 'booting' ? (
              <div className="flex h-full items-center justify-center">
                <p className="telemetry text-ink-dim" role="status">
                  KUZGUN BAŞLATILIYOR…
                </p>
              </div>
            ) : phase === 'native_required' ? (
              <NativeRequired />
            ) : phase === 'onboarding' ? (
              <OnboardingWizard />
            ) : (
              <UnlockScreen />
            )}
          </Framed>
        )}
      </div>
      {!showDecoy && phase === 'unlocked' && <RadialCommandRing />}
      {!showDecoy && <Toast message={toast} onClose={() => showToast(null)} />}
    </div>
  );
}
