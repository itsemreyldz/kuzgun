// Permissions given to one site for a while, short pauses of the Shield, and a site's own data.
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { panes } from '../../lib/panes';
import { clock, originOf, untilText, wantName } from '../../lib/permits';
import { siteOf } from '../../lib/site';
import { type Context } from '../context';
import { isLive } from '../model';
import { type UIState } from '../types';

export function sitesSlice(ctx: Context) {
  const { get, set, fail } = ctx;
  /** The pages of a site are made anew: what is put into a page is fixed when it is made. */
  const reopen = async (site: string) => {
    const ids = get().tabs.filter((t) => isLive(t) && siteOf(t.url) === site).map((t) => t.id);
    if (!ids.length) return;
    await bridge.panesReset(ids);
    panes.invalidate();
  };
  return {
    async grantSite(tabId, what, minutes) {
      const origin = originOf(get().tabs.find((t) => t.id === tabId)?.url);
      if (!origin) return;
      try {
        await bridge.siteGrant(tabId, origin, what, minutes);
        set((s) => ({ asked: { ...s.asked, [tabId]: (s.asked[tabId] ?? []).filter((a) => a.origin !== origin || a.what !== what) } }));
        const until = minutes === null ? null : Date.now() + minutes * 60_000;
        get().showToast(tx('{0} izni verildi: {1}. Sitede yeniden deneyin.', wantName(what), untilText(until)));
      } catch (e) {
        fail(e);
      }
    },

    async endGrant(id) {
      try {
        await bridge.siteGrantEnd(id);
      } catch (e) {
        fail(e);
      }
    },

    hearGrants({ grants, closed }) {
      if (get().phase !== 'unlocked') return;
      const ended = get().grants.filter((g) => !grants.some((n) => n.id === g.id || (n.what === g.what && n.origin === g.origin && n.scope === g.scope)));
      set({ grants });
      if (closed.length) panes.invalidate();
      if (ended.length) {
        const names = ended.map((g) => wantName(g.what)).join(', ');
        get().showToast(closed.length ? tx('{0} izni bitti; sayfa yeniden açıldı.', names) : tx('{0} izni bitti.', names));
      }
    },

    async pauseShield(url, minutes) {
      const site = siteOf(url);
      if (!site) return;
      try {
        const until = await bridge.shieldPause(url, minutes);
        set((s) => {
          const { [site]: _, ...rest } = s.shieldPauses;
          return { shieldPauses: until ? { ...rest, [site]: until } : rest };
        });
        get().showToast(until ? tx('{0}: Kalkan {1} saatinde kendiliğinden açılacak.', site, clock(until)) : tx('{0}: kalkan açıldı.', site));
        await reopen(site);
      } catch (e) {
        fail(e);
      }
    },

    async wipeSite(tabId) {
      try {
        await bridge.siteWipe(tabId);
        get().showToast(tx('Sitenin çerezleri ve yerel verisi silindi.'));
      } catch (e) {
        fail(e);
      } finally {
        // Its pages were closed first, whether or not the rest went well.
        panes.invalidate();
      }
    },
  } satisfies Partial<UIState>;
}
