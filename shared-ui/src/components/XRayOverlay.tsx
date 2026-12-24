import { tx } from '../lib/lang';
import { useMemo, useState, type ReactElement } from 'react';
import { useUI } from '../store';
import { CATEGORY_LABEL } from '../i18n';
import { clock, shortUrl } from '../lib/telemetry';
import type { Category } from '../lib/types';
import { CloseIcon, CookieIcon, EyeIcon, FingerprintIcon, ShieldIcon } from './icons';
import { Drawer, Empty } from './ui';

const CATEGORY_ICON: Record<Category, ReactElement> = {
  ad: <ShieldIcon width={16} height={16} />,
  tracker: <EyeIcon width={16} height={16} />,
  fingerprint: <FingerprintIcon width={16} height={16} />,
  cookie: <CookieIcon width={16} height={16} />,
  malware: <CloseIcon width={16} height={16} />,
};

const ALL: Category[] = ['tracker', 'ad', 'fingerprint', 'cookie', 'malware'];

/**
 * Every tracker, cookie and fingerprinting attempt the shield stopped, newest first, beside the page it happened on.
 * The shell pushes a notification whenever there is something new.
 */
export function XRayOverlay() {
  const xray = useUI((s) => s.xray);
  const events = useUI((s) => s.events);
  const stats = useUI((s) => s.stats);
  const setXray = useUI((s) => s.setXray);
  const [only, setOnly] = useState<Category | null>(null);

  const shown = useMemo(() => {
    const list = only ? events.filter((e) => e.kind === only) : events;
    return [...list].reverse().slice(0, 100);
  }, [events, only]);

  const count = (c: Category) => events.filter((e) => e.kind === c).length;

  if (!xray) return null;
  const chip = (key: string, on: boolean, choose: () => void, text: string) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onClick={choose}
      className={`h-7 cursor-pointer rounded-full px-3 text-xs font-medium transition-colors duration-150 ${on ? 'bg-wash/[0.12] text-ink' : 'text-ink-dim hover:bg-wash/[0.06] hover:text-ink'}`}
    >
      {text}
    </button>
  );
  return (
    <Drawer title={tx('X-Ray: engellenen izleyiciler')} onClose={() => setXray(false)} icon={<EyeIcon width={18} height={18} />}>
      <p className="px-4 pt-3 text-xs tabular-nums text-ink-dim">
        {stats?.blocked_total ?? 0} {tx('engellendi •')} {stats?.rules ?? 0} {tx('kural')}
      </p>
      <div className="flex flex-wrap gap-1 border-b border-line px-2 py-2" role="group" aria-label={tx('Kategoriye göre süz')}>
        {chip('all', only === null, () => setOnly(null), tx('Tümü {0}', events.length))}
        {/* A kind of which there is none is nothing to choose. */}
        {ALL.filter((c) => count(c) > 0 || only === c).map((c) => chip(c, only === c, () => setOnly(only === c ? null : c), `${CATEGORY_LABEL[c]} ${count(c)}`))}
      </div>
      {shown.length === 0 ? (
        <Empty icon={<ShieldIcon width={24} height={24} />} title={tx('Bu oturumda engellenen öğe yok.')}>
          {tx('Kalkan')} {stats?.enabled === false ? tx('kapalı.') : tx('aktif ve izliyor.')}
        </Empty>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto py-1" aria-live="polite" aria-relevant="additions">
          {shown.map((e) => (
            <li key={e.seq} className="border-b border-line px-4 py-2 last:border-b-0">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className={`flex items-center gap-1.5 font-medium ${e.kind === 'malware' ? 'text-danger-ink' : 'text-ink-dim'}`}>
                  {CATEGORY_ICON[e.kind]}
                  {CATEGORY_LABEL[e.kind]}
                </span>
                <time className="tabular-nums text-ink-dim" dateTime={new Date(e.ts_ms).toISOString()}>
                  {clock(e.ts_ms)}
                </time>
              </div>
              <p className="mt-1 break-all text-[13px] text-ink" title={e.target}>
                {e.kind === 'fingerprint' ? e.target : shortUrl(e.target)}
              </p>
              <p className="mt-0.5 break-all font-mono text-[11px] text-ink-dim">{e.rule}</p>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
