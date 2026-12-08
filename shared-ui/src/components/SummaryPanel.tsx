import { ContextCard, PanelActions, PanelFooter, Skeleton } from '../features/panel/parts';
import { tx } from '../lib/lang';
import { useUI } from '../store';
import { titleFor } from '../lib/url';
import { SparkIcon } from './icons';
import { Drawer } from './ui';

/** Result of "Sayfayı Özetle": extractive summary computed on this device. */
export function SummaryPanel() {
  const summary = useUI((s) => s.summary);
  const close = useUI((s) => s.closeSummary);
  const tabId = useUI((s) => s.tabs.find((t) => t.url === s.summary.url)?.id);

  if (summary.status === 'idle') return null;
  const result = summary.status === 'done' ? summary.result : null;
  const title = result?.title || titleFor(summary.url);
  const sentences = result?.sentences ?? [];

  return (
    <Drawer
      title={tx('Yerel özet')}
      icon={<SparkIcon width={16} height={16} />}
      onClose={close}
      actions={<PanelActions title={title} url={summary.url} text={sentences.map((s) => `• ${s}`).join('\n')} />}
    >
      <section aria-label={tx('Sayfa özeti')} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <ContextCard url={summary.url} title={result?.channel ? `${title} · ${result.channel}` : title} tabId={tabId} />
        <div aria-live="polite">
          {summary.status === 'loading' && <Skeleton label={tx('Sayfa cihazınızda okunuyor ve özetleniyor…')} />}
          {summary.status === 'error' && (
            <p role="alert" className="text-sm text-danger-ink">
              {summary.error}
            </p>
          )}
          {result &&
            (sentences.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line-strong p-4 text-center text-sm text-ink-dim">
                {tx('Bu sayfada özetlenecek yeterli metin veya altyazı bulunamadı.')}
              </p>
            ) : (
              <ul className="list-disc space-y-3 pl-5 text-sm leading-relaxed marker:text-accent">
                {sentences.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            ))}
        </div>
      </section>
      <PanelFooter words={result?.word_count ?? 0} engine={tx('Cihaz içi özet')} />
    </Drawer>
  );
}
