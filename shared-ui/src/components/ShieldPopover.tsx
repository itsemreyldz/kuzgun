import { tx } from '../lib/lang';
import { useEffect, useMemo, useRef, useState } from 'react';
import { activeTab, useUI } from '../store';
import { bridge } from '../lib/bridge';
import { usePaneSuspend } from '../lib/panes';
import { coveredBy, siteOf } from '../lib/site';
import { companyOf } from '../lib/companies';
import { hostOf } from '../lib/url';
import { CATEGORY_LABEL } from '../i18n';
import { ContextCard, PanelActions, PanelFooter, wordsIn } from '../features/panel/parts';
import { RequestWall } from '../features/shield/RequestWall';
import { CloseIcon, ShieldIcon } from './icons';
import { Button, IconButton, Switch, useDialogFocus } from './ui';

/** Per-site privacy card, opened from the shield badge in the address bar. */
export function ShieldPopover() {
  const tab = useUI(activeTab);
  const stats = useUI((s) => s.stats);
  const events = useUI((s) => s.events);
  const vault = useUI((s) => s.vault?.data);
  const setOpen = useUI((s) => s.setShieldOpen);
  const box = useRef<HTMLDivElement>(null);
  usePaneSuspend(true, 'shield');
  useDialogFocus(box, () => setOpen(false), false);
  const [profile, setProfile] = useState('');
  useEffect(() => {
    void bridge.identityGet().then((p) => setProfile(p.id), () => {});
  }, []);

  const site = siteOf(tab?.url);
  const settings = vault?.settings;
  const globalOn = settings?.shield_enabled ?? true;
  const excepted = !!site && !!vault?.shield_exceptions.includes(site);

  // Newest first, one row per blocked host.
  const blocked = useMemo(() => {
    const seen = new Map<string, { host: string; kind: keyof typeof CATEGORY_LABEL; count: number }>();
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]!;
      if (site && siteOf(e.source) !== site) continue;
      const host = hostOf(e.target) || e.target;
      const row = seen.get(host);
      if (row) row.count += 1;
      else seen.set(host, { host, kind: e.kind, count: 1 });
    }
    return [...seen.values()];
  }, [events, site]);

  const companies = [...new Set(blocked.map((b) => companyOf(b.host)).filter((c): c is string => !!c))];

  const status = !globalOn
    ? tx('Kalkan kapalı: izleyiciler engellenmiyor.')
    : excepted
      ? tx('Bu sitede koruma gevşetildi.')
      : companies.length
        ? tx('Korunuyorsunuz. Sizi izlemeye çalışanlar: {0}{1}.', companies.slice(0, 4).join(', '), companies.length > 4 ? tx(' ve {0} şirket daha', companies.length - 4) : '')
        : tx('Korunuyorsunuz.');
  const report = [`${tx('Kalkan denetimi')}: ${site || tx('Açık bir web sayfası yok')}`, status, ...blocked.map((b) => `${b.host} ×${b.count}`)].join('\n');

  return (
    <>
      <div className="fixed inset-0 z-40" aria-hidden="true" onMouseDown={() => setOpen(false)} />
      <div
        ref={box}
        role="dialog"
        aria-label={tx('Kalkan denetimi')}
        className="glass kz-pop absolute left-0 top-9 z-50 flex max-h-[min(640px,80vh)] w-[340px] flex-col rounded-lg shadow-2xl"
      >
        <header className="flex min-h-11 items-center gap-2 border-b border-line pr-1 pl-4">
          <ShieldIcon width={16} height={16} className="text-accent" />
          <h2 className="min-w-0 flex-1 text-[13px] font-semibold">{tx('Kalkan denetimi')}</h2>
          <PanelActions title={`${tx('Kalkan denetimi')}: ${site}`} text={site ? report : ''} url={tab?.url} />
          <IconButton label={tx('Kapat')} onClick={() => setOpen(false)}>
            <CloseIcon width={16} height={16} />
          </IconButton>
        </header>
        <div className="border-b border-line p-3">
          {site && tab ? <ContextCard url={tab.url} title={site} tabId={tab.id} /> : <p className="text-sm font-semibold">{tx('Açık bir web sayfası yok')}</p>}
        </div>

        <p role="status" aria-label={tx('Gizlilik Kalkanı Durumu')} className={`border-b border-line px-4 py-2 text-xs ${globalOn && !excepted ? 'text-accent' : 'text-warn'}`}>
          {status}
        </p>

        <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="divide-y divide-line px-4">
          <Switch
            label={tx('Bu sitede Kalkan')}
            description={!globalOn ? tx('Kalkan tüm sitelerde kapalı') : excepted ? tx('Bu site için istisna tanımlı') : tx('İzleyici ve reklam engelleme')}
            checked={globalOn && !excepted}
            disabled={!site || !globalOn}
            onChange={(on) => tab && void useUI.getState().setSiteShield(tab.url, on)}
          />
          <Switch
            label={tx('Sekme kapanınca bu sitenin çerez ve yerel verilerini otomatik sil')}
            description={tx('Oturumunuz da kapanır; kasa açılırken de silinir.')}
            checked={coveredBy(vault?.shred_sites, tab?.url)}
            disabled={!site}
            onChange={(on) => tab && void useUI.getState().setSiteShred(tab.url, on)}
          />
          <Switch
            label={tx('Kalkan (tüm siteler)')}
            checked={globalOn}
            disabled={!settings}
            onChange={(on) => settings && void useUI.getState().saveSettings({ ...settings, shield_enabled: on })}
          />
          <dl className="space-y-1 py-2 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-dim">{tx('Parmak izi koruması')}</dt>
              <dd className={settings?.fingerprint_guard ? 'text-accent' : 'text-warn'}>
                {settings?.fingerprint_guard ? tx('Açık') : tx('Kapalı')} • {stats?.fingerprints ?? 0}{' '}{tx('deneme')}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-dim">{tx('Üçüncü taraf çerezleri')}</dt>
              <dd className={settings?.block_third_party_cookies ? 'text-accent' : 'text-warn'}>
                {settings?.block_third_party_cookies ? tx('Engelleniyor') : tx('İzinli')}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-dim">{tx('Donanım profili')}</dt>
              <dd className="font-mono">{profile}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-1.5 py-2">
            <Button onClick={() => useUI.getState().openTool({ kind: 'rotate' })}>{tx('Yeni Donanım Profili Üret')}</Button>
            <Button onClick={() => useUI.getState().openTool({ kind: 'email' })}>{tx('@kuzgun.invalid Geçici E-Posta Üret')}</Button>
          </div>
        </div>

        <div className="border-t border-line px-4 py-2">
          <p className="telemetry mb-1 text-ink-faint">
            {site ? tx('BU SİTEDE ENGELLENEN') : tx('BU OTURUMDA ENGELLENEN')} • {blocked.length}
          </p>
          {blocked.length === 0 ? (
            <p className="py-2 text-xs text-ink-dim">{tx('Henüz engellenen bir istek yok.')}</p>
          ) : (
            <ul aria-label={tx('Engellenen izleyiciler')}>
              {blocked.map((b) => (
                <li key={b.host} className="flex items-center gap-2 py-1 text-xs">
                  <span className="min-w-0 flex-1 truncate" title={b.host}>
                    {companyOf(b.host) && <span className="mr-1.5 font-medium">{companyOf(b.host)}</span>}
                    <span className="font-mono text-ink-dim">{b.host}</span>
                  </span>
                  <span className="telemetry text-ink-faint">{CATEGORY_LABEL[b.kind]}</span>
                  <span className="w-8 text-right font-mono text-ink-dim">×{b.count}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {site && tab && <RequestWall tabId={tab.id} url={tab.url} />}
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t border-line p-2">
          {site && globalOn && !excepted && (
            <Button title={tx('Sayfa bozuk görünüyorsa bu sitede korumayı gevşetip sayfayı yeniden açar')} onClick={() => tab && void useUI.getState().setSiteShield(tab.url, false)}>
              {tx('Siteyi onar')}
            </Button>
          )}
          <Button variant="quiet" onClick={() => useUI.getState().setXray(true)}>
            {tx('X-Ray’de canlı izle')}
          </Button>
        </footer>
        <PanelFooter words={site ? wordsIn(report) : 0} engine={tx('Kalkan')} />
      </div>
    </>
  );
}
