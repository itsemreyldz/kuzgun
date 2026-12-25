// What background pages may use: when they rest, which stay as they are, and the video that goes along.
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { grantsFor } from '../../lib/permits';
import { hostKey } from '../../lib/site';
import type { Tab } from '../../lib/types';
import { type Context } from '../context';
import { memo } from '../memo';
import { busyPage, canSleep, canSuspend, isLive, restAfter, sleepPage, visibleIds } from '../model';
import { type UIState } from '../types';

/** Between two looks for heavy pages. */
export const HEAVY_EVERY_MS = 5 * 60_000;
const HEAVY_BYTES = 1.5 * 1024 ** 3;
/** Percent of all processor cores, seen twice. */
const HEAVY_CPU = 25;
const SECOND_LOOK_MS = 4000;

const neverOf = (s: UIState): string[] => s.vault?.data.settings.never_sleep ?? [];

/** Whether the page holds text the user has not sent. One that does not answer counts as holding some. */
const unsaved = (t: Tab): Promise<boolean> =>
  t.suspended ? Promise.resolve(!!t.draft) : t.error ? Promise.resolve(false) : bridge.paneTool<boolean>(t.id, 'unsaved', []).then((yes) => yes === true, () => true);

/** Where a video of the page plays: in the small player, whoever put it there, or in the page, perhaps silently. A frozen page has none. */
const videoOf = (t: Tab): Promise<'out' | 'here' | null> =>
  t.suspended || t.error ? Promise.resolve(null) : bridge.paneFloat(t.id, 'look').then((where) => (where === 'on' ? 'out' : where === 'playing' ? 'here' : null), () => (t.floating ? 'out' : null));

export function pulseSlice(ctx: Context) {
  const { get, set, patchTab } = ctx;

  /** Which of these pages are in use although nobody looks at them; null if that cannot be told. */
  async function inUse(tabs: Tab[]): Promise<Set<string> | null> {
    let audible: string[];
    try {
      audible = await bridge.panesAudible();
    } catch {
      return null; // never discard a page we cannot check
    }
    const busy = new Set(audible);
    await Promise.all(
      tabs.map(async (t) => {
        // Its little window may have been closed since, or the user opened one.
        const video = await videoOf(t);
        if (video) busy.add(t.id);
        if (video !== 'out' && t.floating) patchTab(t.id, (x) => ({ ...x, floating: false }));
        const call = grantsFor(t, get().grants).some((g) => g.used !== null && (g.what === 'camera' || g.what === 'microphone'));
        if (call || (await unsaved(t))) busy.add(t.id);
      }),
    );
    return busy;
  }

  const float = (id: string, floating: boolean) => patchTab(id, (t) => ({ ...t, floating }));

  /** Its tab is on screen again: the video returns to its page. */
  async function bringBack(t: Tab) {
    float(t.id, false);
    if ((await bridge.paneFloat(t.id, 'off').catch(() => 'back')) !== 'closed') return;
    const host = hostKey(t.url);
    if (memo.noFloat.has(host)) return;
    memo.noFloat.add(host);
    get().showToast(tx('Küçük video penceresini kapattınız: {0} için kasa kilitlenene kadar açılmaz.', host));
  }

  async function sendAlong(t: Tab, host: string) {
    const answer = await bridge.paneFloat(t.id, 'on').catch(() => 'none' as const);
    if (answer === 'refused') {
      memo.noFloat.add(host);
      return get().showToast(tx('{0} videosunun ayrı pencerede oynamasına izin vermiyor.', host));
    }
    if (answer !== 'on') return;
    if (get().ghost || get().phase !== 'unlocked') return void bridge.paneFloat(t.id, 'end').catch(() => {});
    // Meanwhile the user may be back.
    if (visibleIds(get()).includes(t.id)) return void bridge.paneFloat(t.id, 'off').catch(() => {});
    float(t.id, true);
  }

  return {
    followVideo(prev) {
      const s = get();
      if (s.phase !== 'unlocked' || s.ghost || prev.ghost) return;
      const now = visibleIds(s);
      for (const t of s.tabs) if (t.floating && now.includes(t.id)) void bringBack(t);
      if (!s.vault?.data.settings.auto_pip) return;
      for (const t of s.tabs) {
        // A private page does not leave its window.
        if (!visibleIds(prev).includes(t.id) || now.includes(t.id) || !isLive(t) || t.isPrivate || !t.playing || t.muted || t.floating) continue;
        const host = hostKey(t.url);
        if (host && !memo.noFloat.has(host)) void sendAlong(t, host);
      }
    },

    async suspendIdleTabs() {
      const s = get();
      if (!s.vault?.data.settings.memory_saver || s.ghost) return;
      const visible = visibleIds(s);
      const due = s.tabs.filter((t) => canSuspend(t, visible, neverOf(s)) && Date.now() - t.lastActive >= restAfter(s).freeze);
      for (const t of due) {
        const stillDue = (state: UIState) => {
          const tab = state.tabs.find((x) => x.id === t.id);
          return tab && tab.lastActive === t.lastActive && tab.url === t.url && !state.ghost &&
            state.vault?.data.settings.memory_saver && canSuspend(tab, visibleIds(state), neverOf(state));
        };
        if (!stillDue(get())) continue;
        // A frozen page cannot be asked any more, so what it holds is noted before.
        const draft = await unsaved(t);
        if (!stillDue(get())) continue;
        // Frozen, it would stand still.
        const video = await videoOf(t);
        if (!stillDue(get())) continue;
        const frozen = !video && !busyPage(t, get().downloads) && (await bridge.paneSuspend(t.id).catch(() => false));
        if (!stillDue(get())) continue;
        // Refused: look again after another period instead of at once.
        patchTab(t.id, (x) => (frozen && !busyPage(x, get().downloads) ? { ...x, suspended: true, draft } : { ...x, lastActive: Date.now() }));
      }
    },

    async sleepIdleTabs() {
      const s = get();
      const settings = s.vault?.data.settings;
      if (!settings?.memory_saver || s.ghost) return;
      const due = (state: UIState) => {
        const options = state.vault?.data.settings;
        if (!options?.memory_saver || state.ghost) return [];
        const limit = restAfter(state).unload;
        const visible = visibleIds(state);
        return state.tabs.filter((t) => canSleep(t, visible, options.never_sleep) && Date.now() - t.lastActive >= limit);
      };
      const candidates = new Set(due(s).map((t) => t.id));
      if (candidates.size === 0) return;
      const busy = await inUse(s.tabs.filter((t) => candidates.has(t.id)));
      if (!busy) return;
      const ids = new Set(due(get()).filter((t) => candidates.has(t.id)).map((t) => t.id));
      if (!ids.size) return;
      set((now) => ({
        tabs: now.tabs.map((t) => {
          if (!ids.has(t.id)) return t;
          // Playing or downloading counts as use: look again after another period.
          return busy.has(t.id) || busyPage(t, now.downloads) ? { ...t, lastActive: Date.now() } : sleepPage(t);
        }),
      }));
    },

    async sleepBackgroundTabs() {
      const at = get();
      const busy = await inUse(at.tabs.filter((t) => isLive(t) && !visibleIds(at).includes(t.id)));
      if (!busy) return;
      const s = get();
      if (s.phase !== 'unlocked' || s.ghost) return;
      const keep = new Set([...visibleIds(s), ...busy]);
      set({ tabs: s.tabs.map((t) => (isLive(t) && !t.isPrivate && !keep.has(t.id) && !neverOf(s).includes(hostKey(t.url)) && !busyPage(t, s.downloads) ? sleepPage(t) : t)) });
    },

    async easeMemory() {
      const asleep = () => get().tabs.filter((t) => t.asleep).length;
      const before = asleep();
      await get().sleepBackgroundTabs();
      if (asleep() > before) set({ toast: tx('Bellek azaldı: arka plan sekmeleri uyutuldu.') });
    },

    setOnBattery: (on) => set({ onBattery: on }),

    toggleNeverSleep(host) {
      const settings = get().vault?.data.settings;
      if (!settings || !host) return;
      const had = settings.never_sleep.includes(host);
      const put = (never_sleep: string[]) => {
        const now = get().vault?.data.settings;
        return now ? get().saveSettings({ ...now, never_sleep }) : Promise.resolve(false);
      };
      const next = had ? settings.never_sleep.filter((h) => h !== host) : [...settings.never_sleep, host];
      void put(next).then((ok) => ok && get().showToast(had ? tx('{0} yeniden uyutulabilir.', host) : tx('{0} artık uyutulmaz.', host), { label: tx('Geri al'), run: () => void put(settings.never_sleep) }));
    },

    async lookForHeavy() {
      const allowed = () => get().phase === 'unlocked' && !get().ghost && !!get().vault?.data.settings.heavy_alert;
      if (!allowed() || Date.now() - memo.heavyAt < HEAVY_EVERY_MS) return;
      memo.heavyAt = Date.now();
      /** Processes that draw only pages in the background, with what they use. */
      const look = async () => {
        const visible = visibleIds(get());
        const all = await bridge.healthSnapshot().catch(() => null);
        return (all?.processes ?? []).filter((p) => p.tabs.length > 0 && !p.tabs.some((id) => visible.includes(id)) && !memo.heavy.has(p.pid));
      };
      const first = await look();
      let heavy = first.find((p) => p.memory >= HEAVY_BYTES);
      if (!heavy && first.some((p) => p.cpu >= HEAVY_CPU)) {
        // Loading a page is not unusual; keeping at it is.
        await new Promise((done) => setTimeout(done, SECOND_LOOK_MS));
        const busy = new Set(first.filter((p) => p.cpu >= HEAVY_CPU).map((p) => p.pid));
        heavy = (await look()).find((p) => busy.has(p.pid) && p.cpu >= HEAVY_CPU);
      }
      const names = get().tabs.filter((t) => heavy?.tabs.includes(t.id)).map((t) => t.title);
      if (!heavy || !names.length || !allowed()) return;
      memo.heavy.add(heavy.pid);
      const text = names.length > 1 ? tx('Arka plandaki {0} sekmenin ortak süreci çok kaynak kullanıyor: {1}', names.length, names.join(', ')) : tx('Arka plandaki sekme çok kaynak kullanıyor: {0}', names[0]!);
      get().showToast(text, { label: tx('Ayrıntılar'), run: () => get().openHealth() });
    },
  } satisfies Partial<UIState>;
}

