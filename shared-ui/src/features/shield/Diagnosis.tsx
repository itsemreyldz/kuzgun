// The card behind "Why did this page not open?" in the Shield. It takes nothing away for good:
// the Shield rests for ten minutes, and what the user keeps for the site can be put back.
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { bridge, toCmdError } from '../../lib/bridge';
import { blockedOn, diagnose, hasOwnRules, noRules, type Area, type Verdict } from '../../lib/diagnose';
import { mark, tx } from '../../lib/lang';
import { grantsFor, originOf, wantName } from '../../lib/permits';
import { siteOf } from '../../lib/site';
import type { SitePrefs, Tab } from '../../lib/types';
import { useUI, vaultTurn } from '../../store';

const AREAS: Record<Area, string> = {
  connection: mark('Bağlantı'),
  certificate: mark('Sertifika'),
  permission: mark('İzinler'),
  filter: mark('İçerik filtresi'),
  engine: mark('Motor desteği'),
};
const VERDICTS: Record<Verdict, [string, string]> = {
  cause: [mark('Neden bu'), 'text-warn'],
  maybe: [mark('Olabilir'), 'text-warn'],
  fine: [mark('Sorun yok'), 'text-ink-dim'],
  unknown: [mark('Bilinmiyor'), 'text-ink-dim'],
};
/** Nothing of ours stands between the user and these; trying again is all there is. */
const OURS = ['blocked', 'lookalike', 'insecure', 'focus', 'tunnel', 'certificate'];

export default function Diagnosis({ tab }: { tab: Tab }) {
  const events = useUI((s) => s.events);
  const asked = useUI((s) => s.asked[tab.id]);
  const grants = useUI((s) => s.grants);
  const site = siteOf(tab.url);
  const guarded = useUI((s) => s.stats?.enabled !== false && !s.vault?.data.shield_exceptions.includes(site) && !s.shieldPauses[site]);
  const sites = useUI((s) => s.vault?.data.sites);
  const [prefs, setPrefs] = useState<SitePrefs | null>(null);
  /** The other browsers, once the user asked for them. */
  const [others, setOthers] = useState<string[] | null>(null);
  useEffect(() => {
    let here = true;
    void bridge.sitePrefs(tab.url)?.then((p) => here && setPrefs(p), () => {});
    return () => {
      here = false;
    };
  }, [tab.url, sites]);

  const given = grantsFor(tab, grants).map((g) => g.what);
  const refused = (asked ?? []).filter((a) => a.origin === originOf(tab.url) && !given.includes(a.what)).map((a) => a.what);
  const found = diagnose({ tab, online: navigator.onLine, blocked: blockedOn(tab.url, events), guarded, refused });
  const cause = found.find((f) => f.verdict === 'cause');
  const maybe = found.some((f) => f.verdict === 'maybe');
  const own = !!prefs && hasOwnRules(prefs);

  const close = () => useUI.getState().setShieldOpen(false);
  const again = () => {
    close();
    void useUI.getState().pageAction('reload');
  };
  const forget = async () => {
    if (!prefs) return;
    const { url } = tab;
    const put = async (p: SitePrefs) => {
      const keep = vaultTurn();
      try {
        return keep(await bridge.sitePrefsSet(url, p));
      } catch (e) {
        useUI.getState().showToast(toCmdError(e).message);
        return false;
      }
    };
    if (!(await put(noRules(prefs)))) return;
    // The page may have been left while the vault was written.
    const s = useUI.getState();
    if (s.tabs.some((t) => t.id === tab.id && t.url === url) && s.activeTabId === tab.id) again();
    s.showToast(tx('{0} için sakladığınız ayarlar geri alındı.', site), { label: tx('Geri al'), run: () => void put(prefs) });
  };

  return (
    <section className="px-4 pb-3" aria-label={tx('Bu sayfa neden açılmadı?')}>
      <p role="status" className="pt-0.5 pb-1.5 text-[13px]">
        {cause ? cause.says : maybe ? tx('Kesin bir neden bulunamadı; aşağıdaki işaretli satırlar olabilir.') : tx('Kesin bir neden bulunamadı. Sorun sitenin kendisinde olabilir.')}
      </p>
      <dl className="divide-y divide-line text-xs">
        {found.map((f) => (
          <div key={f.area} className="py-1.5">
            <div className="flex justify-between gap-3">
              <dt className="font-medium">{tx(AREAS[f.area])}</dt>
              <dd className={VERDICTS[f.verdict][1]}>{tx(VERDICTS[f.verdict][0])}</dd>
            </div>
            {f !== cause && <dd className="mt-0.5 text-ink-dim">{f.area === 'permission' && refused.length ? `${f.says} (${refused.map(wantName).join(', ')})` : f.says}</dd>}
          </div>
        ))}
      </dl>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {/* A page that a form led to is sent again only from its own notice, which says so. */}
        {!tab.error?.form && (
          <Button className="min-h-7 px-2.5 text-xs" onClick={again}>
            {tx('Yeniden dene')}
          </Button>
        )}
        {guarded && !!site && !OURS.includes(tab.error?.code ?? '') && (
          <Button className="min-h-7 px-2.5 text-xs" onClick={() => (close(), void useUI.getState().pauseShield(tab.url, 10))}>
            {tx('Kalkansız dene (10 dakika)')}
          </Button>
        )}
        {own && (
          <Button className="min-h-7 px-2.5 text-xs" title={tx('Gizlediğiniz öğeler, yazı, hız, koyu görünüm ve bu siteye yazdığınız kurallar. Çerezleriniz ve oturumunuz kalır.')} onClick={() => void forget()}>
            {tx('Bu siteye özel ayarlarımı geri al')}
          </Button>
        )}
        {/^https?:/.test(tab.url) && !tab.error?.form && !others && (
          <Button className="min-h-7 px-2.5 text-xs" onClick={() => void bridge.otherBrowsers().then(setOthers, () => setOthers([]))}>
            {tx('Başka tarayıcıda aç…')}
          </Button>
        )}
      </div>
      {others && (
        <div className="mt-2 border-t border-line pt-2 text-xs">
          <p role="status" className="text-ink-dim">
            {!others.length ? tx('Bu bilgisayarda başka tarayıcı bulunamadı.') : tab.isPrivate ? tx('Bu gizli bir sekme: adres öteki tarayıcının geçmişinde kalabilir. Yalnız adres gider.') : tx('Yalnız adres gider; oturumunuz ve çerezleriniz burada kalır.')}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {others.map((name) => (
              <Button key={name} className="min-h-7 px-2.5 text-xs" onClick={() => (close(), void bridge.openElsewhere(tab.url, name).catch((e: unknown) => useUI.getState().showToast(toCmdError(e).message)))}>
                {tx('{0} ile aç', name)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
