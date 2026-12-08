import { useEffect, useState } from 'react';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { coveredBy } from '../../lib/site';
import { type WallRow } from '../../lib/types';
import { useUI } from '../../store';

/** How often the counts are read again, only while the card is open. */
const REFRESH_MS = 1500;

/** The hosts the page of a tab has called, each of which can be blocked for this site. */
export function RequestWall({ tabId, url }: { tabId: string; url: string }) {
  const [rows, setRows] = useState<WallRow[]>([]);
  const chosen = useUI((s) => s.vault?.data.blocked_hosts);

  useEffect(() => {
    let live = true;
    const load = () => void bridge.wallRequests(tabId)?.then((r) => live && setRows(r ?? []), () => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [tabId, chosen]);

  const page = new URL(url).hostname.replace(/^www\./, '');
  // The page's own name (and what it lies under) stays reachable.
  const own = (host: string) => `www.${page}` === host || `www.${page}`.endsWith(`.${host}`);
  const unseen = (chosen ?? [])
    .filter((b) => coveredBy([b.site], url) && !rows.some((r) => r.host === b.host))
    .map((b) => ({ host: b.host, count: 0, stopped: 0, blocked: true }));
  const list = [...rows, ...unseen];

  return (
    <div className="border-t border-line px-4 py-2">
      <p className="telemetry mb-1 text-ink-faint">
        {tx('BU SAYFANIN BAĞLANDIĞI SUNUCULAR')} • {list.length}
      </p>
      {list.length === 0 ? (
        <p className="py-2 text-xs text-ink-dim">{tx('Henüz bir istek görülmedi.')}</p>
      ) : (
        <ul aria-label={tx('Sayfanın istekleri')}>
          {list.map((r) => (
            <li key={r.host} className="flex min-h-7 items-center gap-2 text-xs">
              <span className={`min-w-0 flex-1 truncate font-mono ${r.blocked || r.stopped ? 'text-ink-faint line-through' : 'text-ink-dim'}`} title={r.host}>
                {r.host}
              </span>
              <span className="w-9 text-right font-mono text-ink-faint">×{r.count}</span>
              {own(r.host) ? (
                <span className="w-16 text-right text-ink-faint">{tx('Sayfa')}</span>
              ) : (
                <button
                  type="button"
                  className={`w-16 cursor-pointer text-right hover:underline ${r.blocked ? 'text-accent' : 'text-warn'}`}
                  aria-label={r.blocked ? tx('{0} sunucusunun engelini kaldır', r.host) : tx('{0} sunucusunu engelle', r.host)}
                  onClick={() => void useUI.getState().setHostBlocked(url, r.host, !r.blocked)}
                >
                  {r.blocked ? tx('İzin ver') : tx('Engelle')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
