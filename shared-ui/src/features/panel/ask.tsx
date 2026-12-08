// "Ask this page": the user's own model answers from the page text; without a
// model the closest sentences of the page are shown, and called what they are.

import { useState, type FormEvent } from 'react';
import { Button, inputClass } from '../../components/ui';
import { errorText } from '../../i18n';
import * as ai from '../../lib/ai';
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { searchPage } from '../../lib/pageSearch';

interface Exchange {
  question: string;
  model: boolean;
  lines: string[];
}

export function useAsk(tabId: string | undefined) {
  const [turns, setTurns] = useState<Exchange[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (question: string) => {
    if (!tabId || busy) return;
    setBusy(true);
    setError(null);
    try {
      const doc = await bridge.paneTool<{ blocks: { text: string }[] }>(tabId, 'reader');
      const history = turns
        .filter((t) => t.model)
        .flatMap((t): ai.Turn[] => [{ role: 'user', text: t.question }, { role: 'assistant', text: t.lines.join('\n') }]);
      let answer: Exchange;
      try {
        const text = await bridge.aiChat(ai.chatMessages(ai.pageText(doc.blocks), history, question));
        answer = { question, model: true, lines: [text] };
      } catch (e) {
        const { code } = toCmdError(e);
        if (code !== 'ai_offline' && code !== 'ai_no_model') throw e;
        answer = { question, model: false, lines: searchPage(question, doc.blocks.map((b) => b.text)) };
      }
      setTurns((all) => [...all, answer]);
    } catch (e) {
      const { code, message } = toCmdError(e);
      setError(errorText(code, message));
    } finally {
      setBusy(false);
    }
  };

  return { turns, busy, error, ask };
}

export type Asking = ReturnType<typeof useAsk>;

export function AskLog({ turns, busy, error }: Asking) {
  if (!turns.length && !busy && !error) return null;
  return (
    <div role="log" className="space-y-3 border-t border-line pt-3 text-sm">
      {turns.map((t, i) => (
        <div key={i} className="space-y-1.5">
          <p className="font-medium">{t.question}</p>
          <p className="telemetry text-ink-faint">{t.model ? tx('Yerel model yanıtı') : tx('Yerel model yok: sayfadaki en ilgili cümleler (cihaz içi arama).')}</p>
          {t.lines.length === 0 ? (
            <p className="text-ink-dim">{tx('Sayfada bu soruyla ilgili cümle bulunamadı.')}</p>
          ) : (
            t.lines.map((line, n) => (
              <p key={n} className="leading-relaxed whitespace-pre-wrap">
                {line}
              </p>
            ))
          )}
        </div>
      ))}
      {busy && <p className="text-ink-dim">{tx('Yanıt hazırlanıyor…')}</p>}
      {error && (
        <p role="alert" className="text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}

export function AskForm({ ask, busy }: Asking) {
  const [question, setQuestion] = useState('');
  const send = (e: FormEvent) => {
    e.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setQuestion('');
    void ask(text);
  };
  return (
    <form onSubmit={send} className="flex gap-2 border-t border-line p-3">
      <input className={`${inputClass} min-w-0 flex-1`} aria-label={tx('Bu sayfaya soru sor…')} placeholder={tx('Bu sayfaya soru sor…')} value={question} maxLength={500} onChange={(e) => setQuestion(e.target.value)} />
      <Button type="submit" disabled={busy || !question.trim()}>
        {tx('Sor')}
      </Button>
    </form>
  );
}
