import { useEffect, useMemo, useRef, useState } from 'react';
import { activeTab, useUI } from '../store';
import { bridge } from '../lib/bridge';
import { usePaneSuspend } from '../lib/panes';
import { siteOf } from '../lib/site';
import { companyOf } from '../lib/companies';
import { hostOf } from '../lib/url';
import { CATEGORY_LABEL } from '../i18n';
import { Button, Switch, useDialogFocus } from './ui';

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

  return (
    <>
      <div className="fixed inset-0 z-40" aria-hidden="true" onMouseDown={() => setOpen(false)} />
      <div
        ref={box}
        role="dialog"
        aria-label="Kalkan denetimi"
        className="glass kz-pop absolute left-0 top-9 z-50 flex max-h-[min(640px,80vh)] w-[340px] flex-col rounded-lg shadow-2xl"
      >
        <header className="border-b border-line px-4 py-3">
          <p className="telemetry text-ink-faint">SİTE GİZLİLİĞİ</p>
          <p className="truncate text-sm font-semibold">{site || 'Açık bir web sayfası yok'}</p>
        </header>

        <p role="status" aria-label="Gizlilik Kalkanı Durumu" className={`border-b border-line px-4 py-2 text-xs ${globalOn && !excepted ? 'text-accent' : 'text-warn'}`}>
          {!globalOn
            ? 'Kalkan kapalı: izleyiciler engellenmiyor.'
            : excepted
              ? 'Bu sitede koruma gevşetildi.'
              : companies.length
                ? `Korunuyorsunuz. Sizi izlemeye çalışanlar: ${companies.slice(0, 4).join(', ')}${companies.length > 4 ? ` ve ${companies.length - 4} şirket daha` : ''}.`
                : 'Korunuyorsunuz.'}
        </p>

        <div className="divide-y divide-line px-4">
          <Switch
            label="Bu sitede Kalkan"
            description={!globalOn ? 'Kalkan tüm sitelerde kapalı' : excepted ? 'Bu site için istisna tanımlı' : 'İzleyici ve reklam engelleme'}
            checked={globalOn && !excepted}
            disabled={!site || !globalOn}
            onChange={(on) => tab && void useUI.getState().setSiteShield(tab.url, on)}
          />
          <Switch
            label="Kalkan (tüm siteler)"
            checked={globalOn}
            disabled={!settings}
            onChange={(on) => settings && void useUI.getState().saveSettings({ ...settings, shield_enabled: on })}
          />
          <dl className="space-y-1 py-2 text-xs">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-dim">Parmak izi koruması</dt>
              <dd className={settings?.fingerprint_guard ? 'text-accent' : 'text-warn'}>
                {settings?.fingerprint_guard ? 'Açık' : 'Kapalı'} • {stats?.fingerprints ?? 0} deneme
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-dim">Üçüncü taraf çerezleri</dt>
              <dd className={settings?.block_third_party_cookies ? 'text-accent' : 'text-warn'}>
                {settings?.block_third_party_cookies ? 'Engelleniyor' : 'İzinli'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-dim">Donanım profili</dt>
              <dd className="font-mono">{profile}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-1.5 py-2">
            <Button onClick={() => useUI.getState().openTool({ kind: 'rotate' })}>Yeni Donanım Profili Üret</Button>
            <Button onClick={() => useUI.getState().openTool({ kind: 'email' })}>@kuzgun.invalid Geçici E-Posta Üret</Button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-4 py-2">
          <p className="telemetry mb-1 text-ink-faint">
            {site ? 'BU SİTEDE ENGELLENEN' : 'BU OTURUMDA ENGELLENEN'} • {blocked.length}
          </p>
          {blocked.length === 0 ? (
            <p className="py-2 text-xs text-ink-dim">Henüz engellenen bir istek yok.</p>
          ) : (
            <ul aria-label="Engellenen izleyiciler">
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

        <footer className="flex flex-wrap justify-end gap-2 border-t border-line p-2">
          {site && globalOn && !excepted && (
            <Button title="Sayfa bozuk görünüyorsa bu sitede korumayı gevşetip sayfayı yeniden açar" onClick={() => tab && void useUI.getState().setSiteShield(tab.url, false)}>
              Siteyi onar
            </Button>
          )}
          <Button variant="quiet" onClick={() => useUI.getState().setXray(true)}>
            X-Ray’de canlı izle
          </Button>
        </footer>
      </div>
    </>
  );
}
