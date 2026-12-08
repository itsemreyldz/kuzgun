// An answer of the local assistant (summary, terms check, captions), in the
// same shape as the other result panels.

import { CloseIcon, SparkIcon } from '../../components/icons';
import { Button, IconButton } from '../../components/ui';
import type { Answer } from '../../lib/aiSession';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { ContextCard, PanelActions, PanelFooter, wordsIn } from './parts';

export function AnswerCard({ answer, busy, onClose, onMoments }: { answer: Answer; busy: boolean; onClose: () => void; onMoments: () => void }) {
  const source = useUI((s) => s.tabs.find((t) => t.id === answer.tabId && /^https?:/.test(t.url)));
  return (
    <section aria-label={answer.title} className="mt-3 overflow-hidden rounded-lg border border-line" data-testid="ai-answer">
      <header className="flex min-h-11 items-center gap-2 border-b border-line pr-1 pl-3">
        <SparkIcon width={16} height={16} className="text-accent" />
        <h3 className="min-w-0 flex-1 text-[13px] font-semibold">{answer.title}</h3>
        <PanelActions title={source ? `${answer.title}: ${source.title}` : answer.title} text={answer.text} url={source?.url} />
        <IconButton label={tx('Kapat')} onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </IconButton>
      </header>
      <div className="space-y-3 p-3">
        {source && <ContextCard url={source.url} title={source.title} tabId={source.id} />}
        <p className="max-h-60 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap">{answer.text}</p>
        {answer.title === tx('Altyazı') && (
          <Button variant="quiet" disabled={busy} onClick={onMoments}>
            {tx('Önemli anları çıkar')}
          </Button>
        )}
      </div>
      <PanelFooter words={wordsIn(answer.text)} engine={answer.scanned ? tx('Cihaz içi tarama') : tx('Yerel model')} />
    </section>
  );
}
