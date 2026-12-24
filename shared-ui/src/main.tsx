import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { TitleStrip } from './components/Chrome';
import { ModuleBoundary } from './components/ModuleBoundary';
import { usePaneSuspend } from './lib/panes';
import { watchFaults } from './lib/faults';
import { tellShellTheTheme, wearStartLook } from './lib/shellTheme';
import './index.css';

/** The last line of defence: a frameless window must still be movable and closable. */
function CrashFrame({ children }: { children: ReactNode }) {
  usePaneSuspend(true, 'crash');
  return (
    <div className="flex h-full flex-col">
      <TitleStrip />
      <div className="grid min-h-0 flex-1 place-items-center p-4">{children}</div>
    </div>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
const draw = (what: ReactNode) =>
  createRoot(root).render(
    <StrictMode>
      <ModuleBoundary frame={(card) => <CrashFrame>{card}</CrashFrame>}>{what}</ModuleBoundary>
    </StrictMode>,
  );
watchFaults();
// The shell marks the small launcher and popup windows before any script runs.
if ('__KZ_SPOTLIGHT__' in window) void import('./features/launcher/boot').then((m) => m.launcherElement()).then(draw);
else if ('__KZ_SMALL__' in window) void import('./small/SmallApp').then(({ default: SmallApp }) => <SmallApp />).then(draw);
else if ('__KZ_POPUP__' in window) void import('./popup/boot').then((p) => p.popupElement()).then(draw);
else {
  // Before unlock only the marker files are available, never the vault. The shell already knows this look.
  wearStartLook();
  tellShellTheTheme();
  draw(<App />);
}
