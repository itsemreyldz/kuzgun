import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { mark, tx } from '../../lib/lang';
import { clock, grantsFor, originOf, sizeText, untilText, wantName, WANTS } from '../../lib/permits';
import { siteOf } from '../../lib/site';
import type { Tab } from '../../lib/types';
import type { SiteKept, Want } from '../../lib/types/sites';
import { useUI } from '../../store';
import { WANT_ICON } from './PermissionChip';

const TIMES: { minutes: number | null; name: string }[] = [
  { minutes: 10, name: mark('10 dakika') },
  { minutes: 60, name: mark('1 saat') },
  { minutes: null, name: mark('Kasa kilitlenene kadar') },
];

const small = 'min-h-7 px-2.5 text-xs';

/** Turning the Shield off here for a while; it comes back without being asked. */
export function ShieldPause({ url }: { url: string }) {
  const until = useUI((s) => s.shieldPauses[siteOf(url)]);
  const pause = (minutes: number) => void useUI.getState().pauseShield(url, minutes);
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-2 py-1.5">
      <p className="min-w-0 flex-1 text-[13px]">{until ? tx('Bu sitede {0} saatine kadar kapalı', clock(until)) : tx('Kısa süreliğine kapat')}</p>
      {until ? (
        <Button className={small} onClick={() => pause(0)}>{tx('Şimdi aç')}</Button>
      ) : (
        TIMES.filter((t) => t.minutes !== null).map((t) => (
          <Button key={t.name} className={small} onClick={() => pause(t.minutes!)}>{tx(t.name)}</Button>
        ))
      )}
    </div>
  );
}

function Permission({ tab, what }: { tab: Tab; what: Want }) {
  const grant = useUI((s) => s.grants).find((g) => g.what === what && grantsFor(tab, [g]).length > 0);
  const wished = useUI((s) => (s.asked[tab.id] ?? []).some((a) => a.what === what && a.origin === originOf(tab.url)));
  const [choosing, setChoosing] = useState(false);
  const Icon = WANT_ICON[what];
  const name = wantName(what);
  const state = grant
    ? grant.used
      ? tx('{0} • son kullanım {1}', untilText(grant.until), clock(grant.used))
      : untilText(grant.until)
    : wished
      ? tx('Site istedi, engellendi')
      : tx('Engelli');
  return (
    <li className="py-1.5">
      <div className="flex min-h-8 items-center gap-2.5">
        <Icon width={15} height={15} className={grant ? 'text-warn' : 'text-ink-faint'} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px]">{name}</span>
          <span className={`block text-xs ${grant || wished ? 'text-warn' : 'text-ink-dim'}`}>{state}</span>
        </span>
        {grant ? (
          <Button className={small} aria-label={tx('{0} iznini geri al', name)} title={tx('Sayfa yeniden açılır; açık kamera veya mikrofon kapanır.')} onClick={() => void useUI.getState().endGrant(grant.id)}>
            {tx('Geri al')}
          </Button>
        ) : (
          <Button className={small} aria-label={tx('{0} izni ver', name)} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            {tx('İzin ver')}
          </Button>
        )}
      </div>
      {choosing && !grant && (
        <div role="group" aria-label={tx('{0} izninin süresi', name)} className="flex flex-wrap gap-1.5 pt-1.5 pl-6">
          {TIMES.map((t) => (
            <Button
              key={t.name}
              className={small}
              onClick={() => {
                setChoosing(false);
                void useUI.getState().grantSite(tab.id, what, t.minutes);
              }}
            >
              {tx(t.name)}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

/** What this site may use. Nothing is allowed until it is allowed here, and never for good. */
export function SitePermissions({ tab }: { tab: Tab }) {
  return (
    <section className="px-4 pb-2" aria-label={tx('Site izinleri')}>
      <ul className="divide-y divide-line">
        {WANTS.map((w) => (
          <Permission key={w.what} tab={tab} what={w.what} />
        ))}
      </ul>
    </section>
  );
}

/** An answer that opened below the edge of the card is brought into view. */
const reveal = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'center' });

/** What the site keeps on this computer, and erasing it after its effect was read. */
export function SiteData({ tab }: { tab: Tab }) {
  const [kept, setKept] = useState<SiteKept | null>(null);
  const [asking, setAsking] = useState(false);
  const site = siteOf(tab.url);
  const open = useUI((s) => s.tabs.filter((t) => siteOf(t.url) === site && !t.isPrivate && t.container === tab.container && !t.asleep).length);
  const passing = tab.isPrivate || !!tab.tunnel;
  useEffect(() => {
    if (passing) return;
    let live = true;
    void bridge.siteKept(tab.id).then((k) => live && setKept(k), () => {});
    return () => {
      live = false;
    };
  }, [tab.id, tab.url, passing]);
  const amount = kept ? tx('{0} çerez, {1} yerel veri', kept.cookies, sizeText(kept.bytes)) : tx('Ölçülemedi');
  return (
    <section className="px-4 pb-1" aria-label={tx('Site verisi')}>
      {passing ? (
        <p className="py-1 text-xs text-ink-dim">{tx('Bu sekmenin verisi ayrı tutulur ve sekme kapanınca silinir.')}</p>
      ) : asking ? (
        <div role="group" aria-label={tx('Site verisini sil')} ref={reveal} className="space-y-2 py-1">
          <p className="text-[13px]">{tx('{0} silinecek: {1}. Bu sitedeki oturumunuz kapanır, açık {2} sekme yeniden yüklenir.', site, amount, open)}</p>
          <div className="flex justify-end gap-2">
            <Button className={small} onClick={() => setAsking(false)}>{tx('Vazgeç')}</Button>
            <Button
              variant="danger"
              className={small}
              onClick={() => {
                useUI.getState().setShieldOpen(false);
                void useUI.getState().wipeSite(tab.id);
              }}
            >
              {tx('Sil')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-8 items-center gap-2">
          <p className="min-w-0 flex-1 text-[13px]">{amount}</p>
          <Button className={small} disabled={!kept} onClick={() => setAsking(true)}>{tx('Site verisini sil')}</Button>
        </div>
      )}
    </section>
  );
}
