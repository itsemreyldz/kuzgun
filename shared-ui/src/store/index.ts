import { create } from 'zustand';
import { bridge } from '../lib/bridge';
import { type UIState } from './types';
import { emptySummary, noSplit, initial } from './model';
import { darkened, darkSites, dressPage, applyAmbient, sentAudio, syncAudio, cancelTimers, scheduleSessionSave, noteVisited } from './effects';
import { makeContext } from './context';
import { sessionSlice } from './slices/session';
import { tabsSlice } from './slices/tabs';
import { navigationSlice } from './slices/navigation';
import { paneEventsSlice } from './slices/paneEvents';
import { librarySlice } from './slices/library';
import { toolsSlice } from './slices/tools';
import { memo } from './memo';

export { type Phase, type SplitOrientation, type Panel, type PageMode, type PageModes, DUCK_FACTOR, type SplitState, SPLIT_MIN, SPLIT_MAX, MAX_LIVE_PAGES, VISIT_DELAY_MS, SESSION_DELAY_MS, type SummaryState, type UIState } from './types';
export { makeTab, visibleIds, activeTab, isLive, SUSPEND_AFTER_MS, nextSuspendAt, nextSleepAt, sessionOf, publicNetwork, wholeSession } from './model';
export { hiddenIds } from './effects';

export const useUI = create<UIState>((set, get) => {
  const ctx = makeContext(set, get);
  return {
    ...initial,
    ...sessionSlice(ctx),
    ...tabsSlice(ctx),
    ...navigationSlice(ctx),
    ...paneEventsSlice(ctx),
    ...librarySlice(ctx),
    ...toolsSlice(ctx),
  };
});

useUI.subscribe((s, prev) => {
  if (s.tabs !== prev.tabs) noteVisited(s.tabs);
  if (s.tabs !== prev.tabs && s.phase === 'unlocked' && !s.ghost) {
    scheduleSessionSave();
    syncAudio();
  }
  if ((s.ambient !== prev.ambient || s.sunset !== prev.sunset) && s.phase === 'unlocked') applyAmbient();
  else if (s.ambient !== 'home' || s.sunset) {
    // A frozen page missed the change; give it the light as it wakes.
    for (const t of s.tabs) if (!t.suspended && prev.tabs.find((p) => p.id === t.id)?.suspended) dressPage(t.id);
  }
  // A site was asked to stay dark, or no longer: its open pages follow.
  if (s.vault !== prev.vault && darkSites(s.vault) !== darkSites(prev.vault)) for (const t of s.tabs) dressPage(t.id);
  // Anything that needs the full window brings it back.
  if (s.mini && (s.phase !== 'unlocked' || s.ghost || s.panel || s.paletteOpen || s.tool || s.activeTabId !== prev.activeTabId)) s.setMini(false);
  // Full screen ends with the tab being in front: another tab, a closed tab, a lock.
  if (s.fullscreen && (s.activeTabId !== s.fullscreen || s.phase !== 'unlocked' || !s.tabs.some((t) => t.id === s.fullscreen))) {
    const id = s.fullscreen;
    useUI.setState({ fullscreen: null });
    void bridge.windowFullscreen(false)?.catch(() => {});
    if (s.tabs.some((t) => t.id === id)) void bridge.paneExitFullscreen(id)?.catch(() => {});
  }
  // However the OCR window closes, the picture of the page is dropped.
  if (prev.tool?.kind === 'ocr' && s.tool !== prev.tool) void bridge.ocrDiscard()?.catch(() => {});
});

export function resetUIForTests() {
  cancelTimers();
  memo.savedSession = '';
  memo.listening = false;
  memo.playOrder = [];
  memo.visited.clear();
  sentAudio.clear();
  darkened.clear();
  useUI.setState({ ...initial, summary: emptySummary, split: noSplit });
}
