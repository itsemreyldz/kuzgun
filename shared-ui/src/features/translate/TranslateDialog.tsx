// A marked text in the user's language. The model is the user's own; when it runs on another computer of the network, what
// would be sent, into which language and where is shown first.
import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from '../../components/ui';
import { errorText } from '../../i18n';
import { translateBatch } from '../../lib/ai';
import { bridge, toCmdError } from '../../lib/bridge';
import { language, LANGUAGES, tx } from '../../lib/lang';
import { useUI } from '../../store';

const MOST = 4000;
const close = () => useUI.setState({ tool: null });

/** The computer the model runs on, or `null` when it is this one. */
export function elsewhere(endpoint: string): string | null {
  let host = '';
  try {
    host = new URL(endpoint).hostname;
  } catch {
    return null;
  }
  return host === 'localhost' || host === '[::1]' || /^127\./.test(host) ? null : host;
}

export function TranslateDialog({ tab, text }: { tab: string; text: string }) {
  const server = useUI((s) => elsewhere(s.vault?.data.local.ai_endpoint || 'http://127.0.0.1'));
  const front = useUI((s) => s.activeTabId);
  const [state, setState] = useState<{ at: 'ask' | 'busy' } | { at: 'done'; text: string } | { at: 'failed'; why: string }>({ at: 'ask' });
  // An answer that comes after the window was closed has nobody to tell.
  const open = useRef(true);
  const part = text.slice(0, MOST);

  const go = () => {
    setState({ at: 'busy' });
    void translateBatch([part], bridge.aiChat).then(
      (answer) => open.current && setState({ at: 'done', text: answer.join('\n') }),
      (e: unknown) => open.current && setState({ at: 'failed', why: errorText(toCmdError(e).code, toCmdError(e).message) }),
    );
  };
  useEffect(() => {
    open.current = true;
    if (!server) go();
    return () => {
      open.current = false;
    };
  }, []);
  // It belongs to the page it was marked on.
  useEffect(() => {
    if (front !== tab) close();
  }, [front, tab]);

  return (
    <Modal
      title={tx('Seçili metnin çevirisi')}
      description={server ? tx('Bu metin {0} diline çevrilmek üzere ağınızdaki {1} bilgisayarına gönderilir.', LANGUAGES.find((l) => l.id === language())?.name ?? '', server) : tx('Çeviri bu bilgisayardaki kendi modelinizle yapılır.')}
      onClose={close}
      className="max-w-lg"
    >
      <blockquote className="mt-4 max-h-40 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-line-strong pl-3 text-[13px] text-ink-dim">{part}</blockquote>
      {text.length > MOST && <p className="mt-1 text-xs text-ink-dim">{tx('Yalnız ilk {0} harf çevrilir.', MOST)}</p>}
      <div aria-live="polite" className="mt-4 text-[13px]">
        {state.at === 'busy' && <p className="text-ink-dim">{tx('Çevriliyor…')}</p>}
        {state.at === 'done' && <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words">{state.text}</p>}
        {state.at === 'failed' && <p className="text-danger-ink">{state.why}</p>}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={close}>
          {state.at === 'done' ? tx('Kapat') : tx('Vazgeç')}
        </Button>
        {state.at === 'ask' && server && (
          <Button variant="primary" data-autofocus onClick={go}>
            {tx('Gönder ve çevir')}
          </Button>
        )}
        {state.at === 'failed' && (
          <Button variant="primary" onClick={go}>
            {tx('Yeniden dene')}
          </Button>
        )}
        {state.at === 'done' && (
          <Button variant="primary" data-autofocus onClick={() => void useUI.getState().copyText(state.text, tx('Çeviri kopyalandı.'))}>
            {tx('Çeviriyi kopyala')}
          </Button>
        )}
      </div>
    </Modal>
  );
}
