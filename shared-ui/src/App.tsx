import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useUI } from './store';
import { OnboardingWizard } from './components/OnboardingWizard';
import { UnlockScreen } from './components/UnlockScreen';
import { SplitViewManager } from './components/SplitViewManager';
import { RadialCommandRing } from './components/RadialCommandRing';
import { XRayOverlay } from './components/XRayOverlay';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { SummaryPanel } from './components/SummaryPanel';
import { GhostDecoy } from './components/GhostDecoy';
import { useGhostHotkey } from './components/GhostModeSwitch';
import { StatusBar, TopBar } from './components/Chrome';
import { Toast } from './components/ui';
import { TAGLINE } from './i18n';
import { panes, usePaneSuspend } from './lib/panes';

/** Shield stats/events refresh cadence while the browser is visible. */
export const SHIELD_POLL_MS = 1000;
const TOAST_MS = 4000;

function NativeRequired() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <img src="/kuzgun-icon.svg" alt="" width={64} height={64} />
      <h1 className="text-2xl font-semibold">KUZGUN</h1>
      <p className="max-w-md text-sm text-ink-dim">
        Bu arayüz yalnızca KUZGUN masaüstü uygulamasının içinde çalışır; kasa ve Kalkan cihazınızdaki yerel çekirdekte
        yaşar. Lütfen uygulamayı başlatın.
      </p>
      <p className="telemetry text-ink-dim">{TAGLINE}</p>
    </main>
  );
}

/**
 * Native page webviews paint above all HTML, so anything the UI draws over the
 * content area (X-Ray, Theme Studio, the summary) hides them while it is open.
 * (The radial ring does the same from inside its own component.)
 */
function useOverlaySuspension() {
  const xray = useUI((s) => s.xray);
  const theme = useUI((s) => s.themeOpen);
  const summary = useUI((s) => s.summary.status !== 'idle');
  usePaneSuspend(xray, 'xray');
  usePaneSuspend(theme, 'theme');
  usePaneSuspend(summary, 'summary');
}

/** Tell the shell which tabs exist. Locked or ghosted ⇒ none: every page webview is closed. */
function usePaneTabs() {
  const tabs = useUI((s) => s.tabs);
  const phase = useUI((s) => s.phase);
  const ghost = useUI((s) => s.ghost);
  const live = phase === 'unlocked' && !ghost;
  useEffect(() => {
    panes.setTabs(live ? tabs.map((t) => ({ id: t.id, url: t.url, isPrivate: t.isPrivate })) : []);
  }, [tabs, live]);
}

function Browser() {
  const pollShield = useUI((s) => s.pollShield);
  useOverlaySuspension();

  useEffect(() => {
    void pollShield();
    const id = window.setInterval(() => void pollShield(), SHIELD_POLL_MS);
    return () => window.clearInterval(id);
  }, [pollShield]);

  return (
    <div className="flex h-full flex-col" data-testid="browser">
      <TopBar />
      <main className="flex min-h-0 flex-1 flex-col">
        <SplitViewManager />
      </main>
      <StatusBar />
      <XRayOverlay />
      <SummaryPanel />
      <ThemeStudioModal />
    </div>
  );
}

export default function App() {
  const phase = useUI((s) => s.phase);
  const ghost = useUI((s) => s.ghost);
  const toast = useUI((s) => s.toast);
  const showToast = useUI((s) => s.showToast);
  const boot = useUI((s) => s.boot);

  useGhostHotkey();
  usePaneTabs();

  useEffect(() => {
    void boot();
  }, [boot]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => showToast(null), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [toast, showToast]);

  // Ghost mode only disguises an unlocked browser; other phases keep their own screens.
  const showDecoy = ghost && phase === 'unlocked';

  return (
    <div className={`h-full ${showDecoy ? 'ghost-mode' : ''}`}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={showDecoy ? 'decoy' : phase}
          className="h-full"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          // 0.2 s total morph: 0.1 out + 0.1 in
          transition={{ duration: 0.1, ease: 'easeOut' }}
        >
          {showDecoy ? (
            <GhostDecoy />
          ) : phase === 'booting' ? (
            <div className="flex h-full items-center justify-center">
              <p className="telemetry text-ink-dim" role="status">
                KUZGUN BAŞLATILIYOR…
              </p>
            </div>
          ) : phase === 'native_required' ? (
            <NativeRequired />
          ) : phase === 'onboarding' ? (
            <OnboardingWizard />
          ) : phase === 'locked' ? (
            <UnlockScreen />
          ) : (
            <Browser />
          )}
        </motion.div>
      </AnimatePresence>
      {!showDecoy && phase === 'unlocked' && <RadialCommandRing />}
      {!showDecoy && <Toast message={toast} onClose={() => showToast(null)} />}
    </div>
  );
}
