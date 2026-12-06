import { AnimatePresence, motion } from 'framer-motion';
import { useUI } from '../store';
import { titleFor } from '../lib/url';
import { CloseIcon, SparkIcon } from './icons';

/** Result of "Sayfayı Özetle": extractive summary computed on this device. */
export function SummaryPanel() {
  const summary = useUI((s) => s.summary);
  const close = useUI((s) => s.closeSummary);

  return (
    <AnimatePresence>
      {summary.status !== 'idle' && (
        <motion.section
          aria-label="Sayfa özeti"
          className="glass fixed bottom-12 left-3 z-40 max-h-[60vh] w-[min(460px,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl p-4"
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          <header className="mb-2 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="telemetry flex items-center gap-2 text-accent">
                <SparkIcon width={16} height={16} /> YEREL ÖZET
              </h2>
              <p className="truncate text-sm text-ink-dim">{summary.result?.title ?? titleFor(summary.url)}</p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Özeti kapat"
              className="min-h-11 min-w-11 shrink-0 cursor-pointer rounded-xl text-ink-dim hover:bg-white/10 hover:text-ink"
            >
              <CloseIcon className="mx-auto" />
            </button>
          </header>

          <div aria-live="polite">
            {summary.status === 'loading' && <p className="py-4 text-sm text-ink-dim">Sayfa cihazınızda okunuyor ve özetleniyor…</p>}
            {summary.status === 'error' && (
              <p role="alert" className="py-2 text-sm text-ghost">
                {summary.error}
              </p>
            )}
            {summary.status === 'done' && summary.result && (
              <>
                {summary.result.sentences.length === 0 ? (
                  <p className="py-2 text-sm text-ink-dim">Bu sayfada özetlenecek kadar düz metin bulunamadı.</p>
                ) : (
                  <ul className="list-disc space-y-2 pl-5 text-sm marker:text-accent">
                    {summary.result.sentences.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                )}
                <p className="telemetry mt-3 text-ink-dim">{summary.result.word_count} KELİME • SUNUCU YOK</p>
              </>
            )}
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
