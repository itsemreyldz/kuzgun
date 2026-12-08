import { tx } from '../lib/lang';
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import { bridge } from '../lib/bridge';
import { useUI } from '../store';
import { Emblem, Wordmark } from '../features/brand/Brand';
import { errorText, TAGLINE } from '../i18n';
import { Button, Field, Telemetry } from './ui';
import type { SharesStatus } from '../lib/types';

const SharesRecover = lazy(() => import('./SharesRecover').then((m) => ({ default: m.SharesRecover })));

export function UnlockScreen() {
  const unlock = useUI((s) => s.unlock);
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);
  const [pw, setPw] = useState('');
  const [device, setDevice] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [parts, setParts] = useState<SharesStatus | null>(null);
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    void bridge.helloStatus().then(
      (s) => setDevice(s.supported && s.enabled),
      () => setDevice(false),
    );
    void bridge.sharesStatus().then(setParts, () => setParts(null));
  }, []);

  // Windows shows nothing while the reader waits, and the password stays usable.
  async function touch() {
    setWaiting(true);
    await useUI.getState().unlockWithDevice();
    setWaiting(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pw || busy) return;
    const ok = await unlock(pw);
    setPw('');
    return ok;
  }

  return (
    <main className="flex h-full flex-col items-center justify-center gap-6 bg-obsidian p-4">
      <div className="w-full max-w-sm rounded-lg border border-line bg-surface p-6">
        <div className="mb-4">
          <Emblem size={44} />
        </div>
        <h1 aria-label="KUZGUN" className="mb-1">
          <Wordmark height={18} />
        </h1>
        <p className="mb-5 text-sm text-ink-dim">{tx(TAGLINE)}</p>
        {recovering && parts ? (
          <Suspense fallback={null}>
            <SharesRecover needed={parts.needed} onBack={() => (useUI.setState({ error: null }), setRecovering(false))} />
          </Suspense>
        ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field
            label={tx('Ana parola')}
            type="password"
            autoComplete="current-password"
            autoFocus
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            error={error ? errorText(error.code, error.message) : null}
          />
          <Button type="submit" variant="primary" disabled={!pw || busy}>
            {busy ? tx('Açılıyor…') : tx('Kasayı aç')}
          </Button>
          {device && (
            <Button disabled={busy || waiting} onClick={() => void touch()}>
              {tx('Parmak iziyle aç')}
            </Button>
          )}
          {waiting && (
            <p role="status" className="text-xs text-ink-dim">
              {tx('Parmak izinizi okuyucuya dokundurun…')}
            </p>
          )}
          {parts && (
            <button type="button" className="text-xs text-ink-dim underline hover:text-ink" onClick={() => (useUI.setState({ error: null }), setRecovering(true))}>
              {tx('Parolamı unuttum: kurtarma parçalarıyla aç')}
            </button>
          )}
        </form>
        )}
      </div>
      <Telemetry blocked={0} active={false} />
    </main>
  );
}
