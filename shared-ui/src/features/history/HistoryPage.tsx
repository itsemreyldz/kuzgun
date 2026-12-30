import { tx, locale } from '../../lib/lang';
import { useMemo, useRef, useState } from 'react';
import { useUI } from '../../store';
import { useKept, useReturn } from '../../lib/places';
import { matches } from '../../lib/suggest';
import { clock, shortUrl } from '../../lib/telemetry';
import type { HistoryEntry } from '../../lib/types';
import { openUrl } from '../../components/BookmarksDrawer';
import { Button, Empty, IconButton, inputClass, Switch } from '../../components/ui';
import { Monogram } from '../../components/Monogram';
import { PageFrame } from '../../components/PageFrame';
import { ClockIcon, CloseIcon } from '../../components/icons';

export function dayLabel(ms: number, now = Date.now()): string {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (ms >= midnight) return tx('Bugün');
  if (ms >= midnight - 86_400_000) return tx('Dün');
  return new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' });
}

/** `kuzgun://history`: visits, stored only inside the encrypted vault; one click clears them. */
export default function HistoryPage() {
  const history = useUI((s) => s.vault?.data.history);
  const settings = useUI((s) => s.vault?.data.settings);
  const [query, setQuery] = useKept('history', 'query', '');
  const list = useRef<HTMLDivElement>(null);
  useReturn('history', list);
  const [confirm, setConfirm] = useState(false);

  const days = useMemo(() => {
    const found = (history ?? []).filter((h) => !query.trim() || matches(query, h.title, h.url)).slice(0, 300);
    const out: { label: string; items: HistoryEntry[] }[] = [];
    for (const h of found) {
      const label = dayLabel(h.last_visit_ms);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(h);
      else out.push({ label, items: [h] });
    }
    return out;
  }, [history, query]);

  return (
    <PageFrame title={tx('Geçmiş')} testId="history-page">
      <div className="space-y-1 border-b border-line px-2 pb-2">
        <input
          type="search"
          data-autofocus
          aria-label={tx('Geçmişte ara')}
          placeholder={tx('Geçmişte ara')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={inputClass}
        />
        {settings && (
          <Switch
            label={tx('Geçmişi kaydet')}
            description={tx('Yalnızca şifreli kasada; gizli sekmeler hiç yazılmaz')}
            checked={settings.save_history}
            onChange={(v) => void useUI.getState().saveSettings({ ...settings, save_history: v })}
          />
        )}
      </div>

      <div ref={list} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">
        {days.length === 0 ? (
          <Empty icon={<ClockIcon width={24} height={24} />} title={query ? tx('Eşleşen kayıt yok') : tx('Geçmiş boş')}>
            {query ? tx('Farklı bir arama deneyin.') : tx('Ziyaret ettiğiniz sayfalar burada listelenir.')}
          </Empty>
        ) : (
          days.map((day) => (
            <section key={day.label} aria-label={day.label}>
              <h3 className="kz-list-heading sticky top-0 z-10 bg-obsidian px-2 pt-4 pb-1.5 text-ink-dim">{day.label}</h3>
              <ul>
                {day.items.map((h) => (
                  <li key={h.url} data-row={h.url} className="kz-menu-row group flex items-center rounded-[10px] hover:bg-wash/[0.05]">
                    <button type="button" onClick={(e) => openUrl(h.url, e)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 py-2 text-left">
                      <Monogram site={h} className="h-7 w-7 rounded-lg text-[13px]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px]">{h.title || shortUrl(h.url)}</span>
                        <span className="block truncate text-xs text-ink-faint">{shortUrl(h.url)}</span>
                      </span>
                      <time className="shrink-0 text-xs text-ink-faint tabular-nums" dateTime={new Date(h.last_visit_ms).toISOString()}>
                        {clock(h.last_visit_ms).slice(0, 5)}
                      </time>
                    </button>
                    <IconButton label={tx('{0} kaydını sil', h.title || h.url)} onClick={() => void useUI.getState().removeHistory(h.url)} className="mr-1.5 h-7 min-w-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
                      <CloseIcon width={14} height={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      <footer className="flex items-center justify-between gap-2 border-t border-line px-2 py-3">
        <span className="telemetry text-ink-faint">{history?.length ?? 0}{' '}{tx('kayıt')}</span>
        {confirm ? (
          <span className="flex gap-2">
            <Button variant="quiet" onClick={() => setConfirm(false)}>
              {tx('Vazgeç')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false);
                void useUI.getState().clearHistory();
              }}
            >
              {tx('Evet, hepsini sil')}
            </Button>
          </span>
        ) : (
          <Button disabled={!history?.length} onClick={() => setConfirm(true)}>
            {tx('Geçmişi temizle')}
          </Button>
        )}
      </footer>
    </PageFrame>
  );
}
