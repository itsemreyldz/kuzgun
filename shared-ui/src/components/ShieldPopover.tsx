import { tx } from '../lib/lang';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { activeTab, useUI } from '../store';
import { bridge } from '../lib/bridge';
import { usePaneSuspend } from '../lib/panes';
import { grantsFor } from '../lib/permits';
import { coveredBy, siteOf } from '../lib/site';
import { companyOf } from '../lib/companies';
import { hostOf } from '../lib/url';
import { CATEGORY_LABEL } from '../i18n';
import { PanelActions } from '../features/panel/parts';
import { RequestWall } from '../features/shield/RequestWall';
import { ShieldPause, SiteData, SitePermissions } from '../features/shield/SiteControl';
import { part } from '../lib/part';
import { connectionHere, CONNECTIONS } from './AddressBar';
import { CertificateNote } from './CertificateNote';
import { ChevronDownIcon, CloseIcon, LockIcon, ShieldIcon } from './icons';
import { Button, IconButton, Switch, useDialogFocus } from './ui';

const Diagnosis = part(() => import('../features/shield/Diagnosis'));

/** One line of the card. What it holds is asked for, measured and drawn only once it is opened. */
function Fold({ title, note, startOpen = false, children }: { title: string; note?: string; startOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="border-t border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-10 w-full cursor-pointer items-center gap-2 px-4 text-left text-[13px] hover:bg-wash/[0.05] focus-visible:-outline-offset-2">
        <span className="min-w-0 flex-1">{title}</span>
        {note && <span className="text-xs tabular-nums text-ink-dim">{note}</span>}
        <ChevronDownIcon width={14} height={14} className={`text-ink-dim transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && children}
    </div>
  );
}

/** Per-site privacy card, a small one that hangs from the shield badge in the address bar. */
export function ShieldPopover() {
  const tab = useUI(activeTab);
  const fingerprints = useUI((s) => s.stats?.fingerprints ?? 0);
  const events = useUI((s) => s.events);
  const settings = useUI((s) => s.vault?.data.settings);
  const exceptions = useUI((s) => s.vault?.data.shield_exceptions);
  const shredSites = useUI((s) => s.vault?.data.shred_sites);
  const setOpen = useUI((s) => s.setShieldOpen);
  const paused = useUI((s) => !!s.shieldPauses[siteOf(activeTab(s)?.url)]);
  const box = useRef<HTMLDivElement>(null);
  usePaneSuspend(true, 'shield');
  useDialogFocus(box, () => setOpen(false), false);
  // What the site was refused, or was given, is not hidden behind a line that must be opened first.
  const asked = useUI((s) => {
    const t = activeTab(s);
    return !!t && ((s.asked[t.id]?.length ?? 0) > 0 || grantsFor(t, s.grants).length > 0);
  });
  const [profile, setProfile] = useState('');
  useEffect(() => {
    void bridge.identityGet().then((p) => setProfile(p.id), () => {});
  }, []);

  const site = siteOf(tab?.url);
  const globalOn = settings?.shield_enabled ?? true;
  const excepted = !!site && !!exceptions?.includes(site);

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

  const connection = connectionHere(tab);
  const guarded = globalOn && !excepted && !paused;
  const status = !globalOn
    ? tx('Kalkan kapalı: izleyiciler engellenmiyor.')
    : excepted || paused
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
        className="glass kz-shield kz-pop absolute left-0 top-[calc(100%+6px)] z-50 flex max-h-[min(600px,calc(100vh-72px))] w-[min(340px,calc(100vw-24px))] flex-col rounded-lg shadow-2xl"
      >
        <header className="flex items-center gap-3 pt-3.5 pr-2 pb-1 pl-4">
          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${guarded ? 'bg-accent/12 text-accent' : 'bg-warn/15 text-warn'}`}>
            <ShieldIcon width={19} height={19} />
          </span>
          <h2 data-autofocus tabIndex={-1} className="min-w-0 flex-1 truncate text-sm font-semibold" style={{ outline: 'none' }} title={site || undefined}>
            {site || tx('Açık bir web sayfası yok')}
          </h2>
          <PanelActions title={`${tx('Kalkan denetimi')}: ${site}`} text={site ? report : ''} url={tab?.url} />
          <IconButton label={tx('Kapat')} onClick={() => setOpen(false)}>
            <CloseIcon width={16} height={16} />
          </IconButton>
        </header>
        <p role="status" aria-label={tx('Gizlilik Kalkanı Durumu')} className={`px-4 pt-1 pb-2 text-[13px] ${guarded ? 'text-ink-dim' : 'text-warn'}`}>
          {status}
          {connection && (
            <span className={`mt-1 flex items-center gap-1.5 ${connection === 'open' ? 'text-warn' : 'text-ink-dim'}`}>
              {connection === 'sealed' && <LockIcon width={13} height={13} className="shrink-0" />}
              {CONNECTIONS[connection]()}
            </span>
          )}
        </p>
        {connection === 'sealed' && tab && (
          <div className="-mt-1 px-4 pb-2 text-xs">
            <CertificateNote key={tab.url} id={tab.id} url={tab.url} />
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto pb-1">
          <div className="px-4">
            <Switch
              label={tx('Bu sitede Kalkan')}
              description={!globalOn ? tx('Kalkan tüm sitelerde kapalı') : excepted ? tx('Bu site için istisna tanımlı') : undefined}
              checked={globalOn && !excepted}
              disabled={!site || !globalOn}
              onChange={(on) => tab && void useUI.getState().setSiteShield(tab.url, on)}
            />
            {site && tab && globalOn && !excepted && <ShieldPause url={tab.url} />}
          </div>

          {site && tab && (
            <Fold key={`${tab.id} ${tab.error?.code ?? ''}`} title={tab.error ? tx('Bu sayfa neden açılmadı?') : tx('Bu sayfa neden düzgün çalışmıyor?')} startOpen={!!tab.error}>
              <Diagnosis tab={tab} />
            </Fold>
          )}
          <Fold title={tx('Engellenenler ve bağlantılar')} note={String(blocked.length)}>
            <div className="px-4 pb-2">
              {blocked.length === 0 ? (
                <p className="py-1 text-xs text-ink-dim">{tx('Henüz engellenen bir istek yok.')}</p>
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
          </Fold>
          {site && tab && (
            <>
              <Fold title={tx('Site izinleri')} startOpen={asked}>
                <SitePermissions tab={tab} />
              </Fold>
              <Fold title={tx('Site verisi')}>
                <SiteData key={tab.id} tab={tab} />
                <div className="px-4 pb-1">
                  <Switch
                    label={tx('Sekme kapanınca bu sitenin çerez ve yerel verilerini otomatik sil')}
                    description={tx('Oturumunuz da kapanır; kasa açılırken de silinir.')}
                    checked={coveredBy(shredSites, tab.url)}
                    onChange={(on) => void useUI.getState().setSiteShred(tab.url, on)}
                  />
                </div>
              </Fold>
            </>
          )}
          <Fold title={tx('Koruma ayrıntıları')}>
            <div className="px-4 pb-2">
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
                    {settings?.fingerprint_guard ? tx('Açık') : tx('Kapalı')} • {fingerprints}{' '}{tx('deneme')}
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
              <div className="flex flex-col gap-1.5 py-1">
                <Button onClick={() => useUI.getState().openTool({ kind: 'rotate' })}>{tx('Yeni Donanım Profili Üret')}</Button>
                <Button onClick={() => useUI.getState().openTool({ kind: 'email' })}>{tx('@kuzgun.invalid Geçici E-Posta Üret')}</Button>
              </div>
            </div>
          </Fold>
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
      </div>
    </>
  );
}
