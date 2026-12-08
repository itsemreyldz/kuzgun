import { useState } from 'react';
import { AskForm, AskLog, useAsk } from '../features/panel/ask';
import { ContextCard, PanelActions, PanelFooter, Skeleton } from '../features/panel/parts';
import { mark, tx } from '../lib/lang';
import type { PageSummary } from '../lib/types';
import { useUI } from '../store';
import { titleFor } from '../lib/url';
import { SparkIcon } from './icons';
import { Drawer } from './ui';

const VIEWS = [
  { id: 'sentences', label: mark('3 Maddede Öz'), none: mark('Bu sayfada özetlenecek yeterli metin veya altyazı bulunamadı.') },
  { id: 'figures', label: mark('Rakamlar & Tarihler'), none: mark('Bu sayfada sayı veya tarih içeren cümle bulunamadı.') },
  { id: 'critical', label: mark('Kritik Noktalar'), none: mark('Bu sayfada uyarı, koşul veya süre bildiren cümle bulunamadı.') },
] as const;

/** Result of "Sayfayı Özetle": extractive summary computed on this device. */
export function SummaryPanel() {
  const summary = useUI((s) => s.summary);
  if (summary.status === 'idle') return null;
  // A new page starts on the gist with no questions asked.
  return <Summary key={summary.url} />;
}

function Summary() {
  const summary = useUI((s) => s.summary);
  const close = useUI((s) => s.closeSummary);
  const tabId = useUI((s) => s.tabs.find((t) => t.url === s.summary.url)?.id);
  const [view, setView] = useState<(typeof VIEWS)[number]['id']>('sentences');
  const asking = useAsk(tabId);

  const result: PageSummary | null = summary.status === 'done' ? summary.result : null;
  const title = result?.title || titleFor(summary.url);
  const lines = result?.[view] ?? [];
  const shown = VIEWS.find((v) => v.id === view)!;
  // With nothing to summarise at all, the three views would only repeat it.
  const hasText = !!result && result.sentences.length > 0;

  return (
    <Drawer
      title={tx('Yerel özet')}
      icon={<SparkIcon width={16} height={16} />}
      onClose={close}
      actions={<PanelActions title={title} url={summary.url} text={lines.map((s) => `• ${s}`).join('\n')} />}
    >
      <section aria-label={tx('Sayfa özeti')} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <ContextCard url={summary.url} title={result?.channel ? `${title} · ${result.channel}` : title} tabId={tabId} />
        {hasText && (
          <div role="group" aria-label={tx('Özet görünümü')} className="flex flex-wrap gap-1">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => setView(v.id)}
                className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs transition-colors ${view === v.id ? 'border-accent/60 text-ink' : 'border-line text-ink-dim hover:text-ink'}`}
              >
                {tx(v.label)}
              </button>
            ))}
          </div>
        )}
        <div aria-live="polite">
          {summary.status === 'loading' && <Skeleton label={tx('Sayfa cihazınızda okunuyor ve özetleniyor…')} />}
          {summary.status === 'error' && (
            <p role="alert" className="text-sm text-danger-ink">
              {summary.error}
            </p>
          )}
          {result &&
            (lines.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line-strong p-4 text-center text-sm text-ink-dim">{tx(shown.none)}</p>
            ) : (
              <ul className="list-disc space-y-3 pl-5 text-sm leading-relaxed marker:text-accent">
                {lines.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            ))}
        </div>
        <AskLog {...asking} />
      </section>
      {tabId && result && <AskForm {...asking} />}
      <PanelFooter words={result?.word_count ?? 0} engine={tx('Cihaz içi özet')} />
    </Drawer>
  );
}
