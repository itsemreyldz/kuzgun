import { tx } from '../lib/lang';
import { useMemo, useState, type ReactElement } from 'react';
import { useUI } from '../store';
import { CATEGORY_LABEL } from '../i18n';
import { clock, shortUrl } from '../lib/telemetry';
import type { Category } from '../lib/types';
import { CloseIcon, CookieIcon, EyeIcon, FingerprintIcon, ShieldIcon } from './icons';

const CATEGORY_ICON: Record<Category, ReactElement> = {
  ad: <ShieldIcon width={16} height={16} />,
  tracker: <EyeIcon width={16} height={16} />,
  fingerprint: <FingerprintIcon width={16} height={16} />,
  cookie: <CookieIcon width={16} height={16} />,
  malware: <CloseIcon width={16} height={16} />,
};

const ALL: Category[] = ['tracker', 'ad', 'fingerprint', 'cookie', 'malware'];

/**
 * Live X-Ray: every tracker, cookie and fingerprinting attempt the shield
 * stopped, newest first. The shell pushes a notification whenever there is something new.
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
  return (
        <aside
          aria-label={tx('X-Ray: engellenen izleyiciler')}
          className="glass kz-slide fixed bottom-[26px] right-0 top-[var(--kz-top,81px)] z-40 flex w-[min(380px,100vw)] flex-col border-y-0 border-r-0"
        >
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <h2 className="telemetry flex items-center gap-2 text-danger-ink">
                <span className="h-1.5 w-1.5 rounded-full bg-ghost" aria-hidden="true" />
                {tx('X-RAY CANLI')}
              </h2>
              <p className="telemetry mt-0.5 text-ink-dim">
                {stats?.blocked_total ?? 0}{' '}{tx('engellendi •')}{' '}{stats?.rules ?? 0}{' '}{tx('kural')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setXray(false)}
              aria-label={tx('X-Ray’i kapat')}
              className="min-h-11 min-w-11 cursor-pointer rounded-md text-ink-dim hover:bg-wash/10 hover:text-ink"
            >
              <CloseIcon className="mx-auto" />
            </button>
          </header>

          <div className="flex flex-wrap gap-1.5 border-b border-line p-3" role="group" aria-label={tx('Kategoriye göre süz')}>
            <button
              type="button"
              aria-pressed={only === null}
              onClick={() => setOnly(null)}
              className={`telemetry min-h-9 cursor-pointer rounded-md border px-2.5 ${
                only === null ? 'border-accent text-accent' : 'border-line text-ink-dim hover:text-ink'
              }`}
            >
              {tx('TÜMÜ {0}', events.length)}
            </button>
            {ALL.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={only === c}
                onClick={() => setOnly(only === c ? null : c)}
                className={`telemetry flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 ${
                  only === c ? 'border-ghost text-danger-ink' : 'border-line text-ink-dim hover:text-ink'
                }`}
              >
                {CATEGORY_ICON[c]}
                {CATEGORY_LABEL[c]} {count(c)}
              </button>
            ))}
          </div>

          <ul className="flex-1 space-y-1 overflow-y-auto p-2" aria-live="polite" aria-relevant="additions">
            {shown.length === 0 ? (
              <li className="px-3 py-8 text-center text-sm text-ink-dim">
                <ShieldIcon className="mx-auto mb-2 text-accent" width={28} height={28} />
                {tx('Bu oturumda engellenen öğe yok.')}
                <br />
                {tx('Kalkan')}{' '}{stats?.enabled === false ? tx('kapalı.') : tx('aktif ve izliyor.')}
              </li>
            ) : (
              shown.map((e) => (
                <li key={e.seq} className="rounded-md border border-line bg-obsidian px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="telemetry flex items-center gap-1.5 text-danger-ink">
                      {CATEGORY_ICON[e.kind]}
                      {CATEGORY_LABEL[e.kind]}
                    </span>
                    <time className="telemetry text-ink-dim" dateTime={new Date(e.ts_ms).toISOString()}>
                      {clock(e.ts_ms)}
                    </time>
                  </div>
                  <p className="mt-1 break-all font-mono text-xs text-ink" title={e.target}>
                    {e.kind === 'fingerprint' ? e.target : shortUrl(e.target)}
                  </p>
                  <p className="mt-0.5 break-all font-mono text-[11px] text-ink-dim">{e.rule}</p>
                </li>
              ))
            )}
          </ul>
        </aside>
  );
}
