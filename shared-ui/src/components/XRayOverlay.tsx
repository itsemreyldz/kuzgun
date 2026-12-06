import { useMemo, useState, type ReactElement } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useUI } from '../store';
import { CATEGORY_LABEL } from '../i18n';
import { clock, shortUrl } from '../lib/telemetry';
import type { Category } from '../lib/types';
import { HudFrame } from './fx';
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
 * stopped, newest first. State comes from the store's shield poller.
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

  return (
    <AnimatePresence>
      {xray && (
        <motion.aside
          aria-label="X-Ray: engellenen izleyiciler"
          className="fixed bottom-12 right-3 top-[7.25rem] z-40 flex w-[min(380px,calc(100vw-1.5rem))] flex-col"
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          <HudFrame
            chamfer={18}
            corners={['lt', 'rb']}
            stroke="color-mix(in srgb, var(--kz-ghost) 60%, transparent)"
            fill="rgba(12, 8, 12, 0.82)"
            className="min-h-0 flex-1"
            innerClassName="flex min-h-0 flex-col overflow-hidden"
          >
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <h2 className="telemetry flex items-center gap-2 text-ghost">
                <span className="h-2 w-2 animate-pulse rounded-full bg-ghost" aria-hidden="true" />
                X-RAY CANLI
              </h2>
              <p className="telemetry mt-0.5 text-ink-dim">
                {stats?.blocked_total ?? 0} engellendi • {stats?.rules ?? 0} kural
              </p>
            </div>
            <button
              type="button"
              onClick={() => setXray(false)}
              aria-label="X-Ray’i kapat"
              className="min-h-11 min-w-11 cursor-pointer rounded-xl text-ink-dim hover:bg-white/10 hover:text-ink"
            >
              <CloseIcon className="mx-auto" />
            </button>
          </header>

          <div className="flex flex-wrap gap-1.5 border-b border-line p-3" role="group" aria-label="Kategoriye göre süz">
            <button
              type="button"
              aria-pressed={only === null}
              onClick={() => setOnly(null)}
              className={`telemetry min-h-9 cursor-pointer rounded-lg border px-2.5 ${
                only === null ? 'border-accent text-accent' : 'border-line text-ink-dim hover:text-ink'
              }`}
            >
              TÜMÜ {events.length}
            </button>
            {ALL.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={only === c}
                onClick={() => setOnly(only === c ? null : c)}
                className={`telemetry flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 ${
                  only === c ? 'border-ghost text-ghost' : 'border-line text-ink-dim hover:text-ink'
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
                Bu oturumda engellenen öğe yok.
                <br />
                Kalkan {stats?.enabled === false ? 'kapalı.' : 'aktif ve izliyor.'}
              </li>
            ) : (
              shown.map((e) => (
                <li key={e.seq} className="rounded-xl border border-line bg-black/30 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="telemetry flex items-center gap-1.5 text-ghost">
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
          </HudFrame>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
