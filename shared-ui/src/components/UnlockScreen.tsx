import { tx } from '../lib/lang';
import { useEffect, useState, type FormEvent } from 'react';
import { part } from '../lib/part';
import { bridge } from '../lib/bridge';
import { useUI } from '../store';
import { Emblem, Generation, Wordmark } from '../features/brand/Brand';
import { errorText } from '../i18n';
import { ArrowIcon } from './icons';
import { Scene } from '../features/onboarding/Scene';
import { useShownSide } from '../lib/useSide';
import { Button } from './ui';
import type { SharesStatus } from '../lib/types';

const SharesRecover = part(async () => ({ default: (await import('./SharesRecover')).SharesRecover }));

export function UnlockScreen() {
  const unlock = useUI((s) => s.unlock);
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);
  const [pw, setPw] = useState('');
  const side = useShownSide();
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
    <div className="relative h-full overflow-hidden">
    {/* The window's own look is known before the vault opens; the user's picture is inside it and is not. */}
    <Scene side={side} />
    <main className="kz-lock relative flex h-full px-4 pt-11 pb-8">
      <div className="kz-pane kz-vault m-auto w-full text-center">
        <h1 aria-label="KUZGUN Lykia" className="flex items-center justify-center gap-3">
          <Emblem size={34} />
          <Wordmark height={14} />
          <Generation size={16} />
        </h1>
        <p className="mt-3 mb-6 text-[13px] text-ink-dim">{tx('Kasanız bu bilgisayarda şifreli duruyor.')}</p>
        {recovering && parts ? (
            <SharesRecover needed={parts.needed} onBack={() => (useUI.setState({ error: null }), setRecovering(false))} />
        ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div>
            <label htmlFor="master-password" className="mb-2 block text-xs font-medium text-ink-dim">
              {tx('Ana parola')}
            </label>
            <div className="kz-search flex h-12 items-center rounded-full border pr-1.5 pl-5 transition-[border-color,box-shadow,background-color] duration-150">
              <input
                id="master-password"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={pw}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'master-password-error' : undefined}
                onChange={(e) => setPw(e.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
              />
              <button type="submit" disabled={!pw || busy} title={tx('Kasayı aç')} className="kz-go grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full disabled:cursor-default">
                <span className="sr-only">{busy ? tx('Açılıyor…') : tx('Kasayı aç')}</span>
                <ArrowIcon width={17} height={17} />
              </button>
            </div>
            <p id="master-password-error" role={error ? 'alert' : undefined} className="mt-2.5 text-[13px] empty:hidden text-pretty text-danger-ink">
              {error ? errorText(error.code, error.message) : ''}
            </p>
          </div>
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
    </main>
    </div>
  );
}
