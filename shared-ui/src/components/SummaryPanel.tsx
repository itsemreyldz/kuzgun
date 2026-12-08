import { tx } from '../lib/lang';
import { useUI } from '../store';
import { titleFor } from '../lib/url';
import { Drawer } from './ui';

/** Result of "Sayfayı Özetle": extractive summary computed on this device. */
export function SummaryPanel() {
  const summary = useUI((s) => s.summary);
  const close = useUI((s) => s.closeSummary);

  if (summary.status === 'idle') return null;
  return (
    <Drawer title={tx('Yerel özet')} onClose={close}>
      <section aria-label={tx('Sayfa özeti')} className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-2 text-sm text-ink-dim">{summary.result?.title ?? titleFor(summary.url)}</p>
        <div aria-live="polite">
          {summary.status === 'loading' && <p className="py-4 text-sm text-ink-dim">{tx('Sayfa cihazınızda okunuyor ve özetleniyor…')}</p>}
          {summary.status === 'error' && (
            <p role="alert" className="py-2 text-sm text-danger-ink">
              {summary.error}
            </p>
          )}
          {summary.status === 'done' && summary.result && (
            <>
              {summary.result.sentences.length === 0 ? (
                <p className="py-2 text-sm text-ink-dim">{tx('Bu sayfada özetlenecek yeterli metin veya altyazı bulunamadı.')}</p>
              ) : (
                <ul className="list-disc space-y-2 pl-5 text-sm marker:text-accent">
                  {summary.result.sentences.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              )}
              <p className="telemetry mt-3 text-ink-dim">{tx('{0} KELİME • SUNUCU YOK', summary.result.word_count)}</p>
            </>
          )}
        </div>
      </section>
    </Drawer>
  );
}
