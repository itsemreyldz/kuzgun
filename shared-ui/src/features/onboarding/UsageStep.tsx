// The one thing the first run has to ask: whether KUZGUN asks for a password when it opens.
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { errorText } from '../../i18n';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { WayCards, type Way } from '../usage/modes';
import { VaultStep } from './VaultStep';

export function UsageStep({ create, onBack }: { create: (password: string | null, hello: boolean) => Promise<boolean>; onBack: () => void }) {
  const usage = useUI((s) => s.usage);
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);
  const [way, setWay] = useState<Way | null>(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    void useUI.getState().refreshUsage();
  }, []);
  const offered = usage?.offered ?? true;
  const back = () => {
    useUI.setState({ error: null });
    if (typing) setTyping(false);
    else onBack();
  };
  const footer = (
    <Button variant="quiet" onClick={back} disabled={busy}>
      {tx('Geri')}
    </Button>
  );
  if (typing) {
    return (
      <>
        <VaultStep create={create} />
        <div className="mt-3">{footer}</div>
      </>
    );
  }
  return (
    <section aria-labelledby="ob-h1">
      <h2 id="ob-h1" className="mb-1 text-2xl font-semibold tracking-tight">
        {tx('KUZGUN nasıl açılsın?')}
      </h2>
      <p className="mb-4 text-sm text-ink-dim">{tx('Dilediğiniz zaman Ayarlar’dan değiştirebilirsiniz.')}</p>
      <WayCards value={way} onChange={setWay} offered={offered} />
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger-ink">
          {errorText(error.code, error.message)}
        </p>
      )}
      <div className="mt-5 flex items-center justify-between gap-3">
        {footer}
        <Button variant="primary" className="min-w-28" disabled={!way || busy} onClick={() => (way === 'protected' ? setTyping(true) : void create(null, false))}>
          {busy ? tx('Hazırlanıyor…') : tx('Devam')}
        </Button>
      </div>
    </section>
  );
}
