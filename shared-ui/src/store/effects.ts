// Page lighting, tab sound and the delayed writes of history and session.
import { forgetAllSound } from './sound';
import { bridge } from '../lib/bridge';
import { isDistracting, VOLUME_FACTOR, warmthFor } from '../lib/ambient';
import { type SessionTab, type Tab, type VaultData, type VaultView } from '../lib/types';
import { DUCK_FACTOR, VISIT_DELAY_MS, SESSION_DELAY_MS, type UIState } from './types';
import { activeTab, visibleIds, isLive, wholeSession } from './model';
import { memo } from './memo';
import { hostKey } from '../lib/site';
import { useUI } from './index';

// ───────────────────────────── ambient modes ─────────────────────────────

/** Tabs an ambient mode keeps out of the strip: distracting ones not on screen. */
export function hiddenIds(s: Pick<UIState, 'ambient' | 'revealed' | 'tabs' | 'split' | 'activeTabId'>): string[] {
  if (s.ambient === 'home' || s.revealed) return [];
  const shown = visibleIds(s);
  return s.tabs.filter((t) => !shown.includes(t.id) && isDistracting(t.url)).map((t) => t.id);
}

/** Tabs night mode itself turned dark, to be turned back. */
export const darkened = new Set<string>();

export type Look = Pick<UIState, 'ambient' | 'sunset' | 'vault'>;
export const warmthNow = (s: Look) => warmthFor(s.vault?.data.settings.warm_filter ?? 0, s.ambient, s.sunset);

/** Sites the user asked to keep dark, as one comparable line. */
export const darkSites = (vault: VaultView | null | undefined) =>
  (vault?.data.sites ?? []).filter((p) => p.dark).map((p) => p.host).join(' ');

function wantsDark(s: Pick<UIState, 'ambient' | 'vault'>, url: string) {
  if (s.ambient === 'night') return true;
  const sites = s.vault?.data.sites;
  if (!url || !sites?.length) return false;
  const host = hostKey(url);
  return !!host && sites.some(site => site.dark && site.host === host);
}

/** Whether a page may need more (or less) than what the shell gave it on load. */
export function needsDressing(id: string): boolean {
  const s = useUI.getState();
  const url = s.tabs.find((t) => t.id === id)?.url ?? '';
  return s.ambient !== 'home' || s.sunset || darkened.has(id) || wantsDark(s, url);
}

function setDark(id: string, dark: boolean) {
  void bridge.paneForceDark(id, dark)?.catch(() => {});
  useUI.setState((now) => ({ tabs: now.tabs.map((x) => (x.id === id ? { ...x, dark } : x)) }));
}

/** Give one page the current light, and the dark when the night or its site asks for it. */
export function dressPage(id: string) {
  const s = useUI.getState();
  const t = s.tabs.find((x) => x.id === id);
  if (!t) return;
  const dark = wantsDark(s, t.url);
  // Only what was darkened here is turned back; a tab the user darkened stays.
  if (!dark && darkened.delete(id) && t.dark) setDark(id, false);
  if (!t.url || t.error) return;
  if (!t.asleep) void bridge.paneTool(id, 'warm', [warmthNow(s)])?.catch(() => {});
  if (dark && !t.dark) {
    darkened.add(id);
    setDark(id, true);
  }
}

/** Apply a change of mode or of sunset to everything that is open. */
export function applyAmbient() {
  const s = useUI.getState();
  void bridge.noticesQuiet(s.ambient !== 'home' || s.sunset)?.catch(() => {});
  for (const t of s.tabs) dressPage(t.id);
  syncAudio();
}

// ───────────────────────────── sound ─────────────────────────────

/** Playing tabs, oldest first: the newest one keeps its volume. */
/** What the shell was last told per tab (`muted:volume`). */
export const sentAudio = new Map<string, string>();

/** Push each page's mute and loudness to the shell when they differ from what it has. */
export function syncAudio() {
  const s = useUI.getState();
  const duck = !!s.vault?.data.settings.auto_duck;
  const audible = s.tabs.filter((t) => isLive(t) && t.playing && !t.muted).map((t) => t.id);
  memo.playOrder = [...memo.playOrder.filter((id) => audible.includes(id)), ...audible.filter((id) => !memo.playOrder.includes(id))];
  const newest = memo.playOrder[memo.playOrder.length - 1];
  for (const t of s.tabs) {
    if (!isLive(t)) continue;
    const ducked = duck && t.id !== newest && memo.playOrder.includes(t.id);
    const factor = VOLUME_FACTOR[s.ambient];
    const own = ducked ? t.volume * DUCK_FACTOR : t.volume;
    // A silent mode mutes and leaves the level alone.
    const muted = t.muted || factor === 0;
    const volume = Math.round(factor === 0 ? own : own * factor);
    const key = `${muted}:${volume}`;
    if ((sentAudio.get(t.id) ?? 'false:100') === key) continue;
    sentAudio.set(t.id, key);
    void bridge.paneSetAudio(t.id, muted, volume).catch(() => sentAudio.delete(t.id));
  }
}

// ───────────────────────────── debounced persistence ─────────────────────────────

export const visitTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function cancelTimers() {
  forgetAllSound();
  for (const t of visitTimers.values()) clearTimeout(t);
  visitTimers.clear();
  if (memo.sessionTimer) clearTimeout(memo.sessionTimer);
  memo.sessionTimer = null;
}

export const patchData = (vault: VaultView | null, patch: Partial<VaultData>): VaultView | null =>
  vault && { ...vault, data: { ...vault.data, ...patch } };

/** Record a page in the encrypted history once its title has settled. */
export function scheduleVisit(id: string) {
  clearTimeout(visitTimers.get(id));
  visitTimers.set(
    id,
    setTimeout(async () => {
      visitTimers.delete(id);
      const s = useUI.getState();
      const tab = s.tabs.find((t) => t.id === id);
      if (!tab?.url || tab.isPrivate || tab.error || s.ghost || !s.vault?.data.settings.save_history) return;
      // The text of the page, for finding it again; failing to is not worth a message.
      if (s.vault.data.settings.recall) void bridge.recallKeep(id)?.catch(() => {});
      try {
        const entry = await bridge.historyRecord(tab.url, tab.title);
        if (!entry) return;
        useUI.setState((now) => ({
          vault: patchData(now.vault, {
            history: [entry, ...(now.vault?.data.history ?? []).filter((h) => h.url !== entry.url)],
          }),
        }));
      } catch {
        /* history is best-effort */
      }
    }, VISIT_DELAY_MS),
  );
}

/** Which tab of the session is in front, for the case that this run is cut off. */
function tellFront(s: UIState, tabs: SessionTab[]) {
  const tab = activeTab(s);
  // The shell keeps web pages only, so only they are counted.
  const at = tab?.url && !tab.isPrivate ? tabs.filter((t) => /^https?:/i.test(t.url)).findIndex((t) => t.url === tab.url && t.title === tab.title) : -1;
  const front = at < 0 ? null : at;
  if (front === memo.front) return;
  memo.front = front;
  void bridge.runFront(front).catch(() => {});
}

export async function saveSessionNow() {
  if (memo.sessionTimer) clearTimeout(memo.sessionTimer);
  memo.sessionTimer = null;
  const s = useUI.getState();
  if (s.phase !== 'unlocked' || s.ghost) return;
  const tabs = wholeSession(s);
  // While the previous session is still on offer, a browser with nothing new must not erase it.
  if (s.restore && tabs.every((t) => t.pinned)) return;
  tellFront(s, tabs);
  const key = JSON.stringify(tabs);
  if (key === memo.savedSession) return;
  memo.savedSession = key;
  try {
    await bridge.sessionSave(tabs);
  } catch {
    memo.savedSession = '';
  }
}

export function scheduleSessionSave() {
  if (memo.sessionTimer) clearTimeout(memo.sessionTimer);
  memo.sessionTimer = setTimeout(() => void saveSessionNow(), SESSION_DELAY_MS);
}

/** Remember where each tab has been (private tabs leave nothing to wipe). */
export function noteVisited(tabs: Tab[]) {
  for (const t of tabs) {
    if (!t.url || t.isPrivate) continue;
    const list = memo.visited.get(t.id) ?? [];
    if (list.at(-1) !== t.url && !list.includes(t.url)) memo.visited.set(t.id, [...list, t.url].slice(-40));
  }
}

/** A tab is going: sites it had been on may have asked to be wiped. */
export function shredClosed(s: UIState, gone: Tab) {
  const visited = memo.visited.get(gone.id) ?? [];
  memo.visited.delete(gone.id);
  if (gone.isPrivate || !s.vault?.data.shred_sites?.length || visited.length === 0) return;
  const container = gone.container ?? '';
  const all = [...s.tabs, ...Object.values(s.parked).flatMap((space) => space.tabs)];
  const open = all.filter((t) => t.id !== gone.id && !t.isPrivate && t.url && (t.container ?? '') === container).map((t) => t.url);
  if (!container) open.push(...s.dockLive, ...s.canvasPages.map((c) => c.url));
  // The shell decides which of these were chosen; a failure is retried when the vault is next opened.
  void bridge.siteShred(gone.id, visited, open, container)?.catch(() => {});
}
