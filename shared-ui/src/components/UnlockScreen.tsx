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
import { startGuest } from '../features/usage/guest';
import { CodeForm, OpenButton, StartOver } from '../features/usage/OpenVault';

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
  const usage = useUI((s) => s.usage);
  const standard = usage?.mode === 'standard';
  // Windows did not give the key: from here on the other ways in are offered.
  const [refused, setRefused] = useState(error?.code === 'device_key');
  const [coding, setCoding] = useState(false);
  useEffect(() => {
    if (error?.code === 'device_key') setRefused(true);
  }, [error]);
  const wrong = error && error.code !== 'device_key' ? errorText(error.code, error.message) : '';
  const asksPassword = !standard || (refused && usage.has_password);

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
        {refused && standard && !coding && (
          <p role="alert" className="mb-5 text-[13px] leading-relaxed text-pretty text-danger-ink">
            {errorText('device_key', '')}
          </p>
        )}
        {recovering && parts ? (
            <SharesRecover needed={parts.needed} onBack={() => (useUI.setState({ error: null }), setRecovering(false))} />
        ) : coding ? (
          <CodeForm onBack={() => (useUI.setState({ error: null }), setCoding(false))} />
        ) : !asksPassword ? (
          <div className="flex flex-col gap-4">
            {!refused && <OpenButton />}
            {wrong && (
              <p role="alert" className="text-[13px] text-pretty text-danger-ink">
                {wrong}
              </p>
            )}
          </div>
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
                aria-invalid={wrong ? true : undefined}
                aria-describedby={wrong ? 'master-password-error' : undefined}
                onChange={(e) => setPw(e.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none"
              />
              <button type="submit" disabled={!pw || busy} title={tx('Kasayı aç')} className="kz-go grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full disabled:cursor-default">
                <span className="sr-only">{busy ? tx('Açılıyor…') : tx('Kasayı aç')}</span>
                <ArrowIcon width={17} height={17} />
              </button>
            </div>
            <p id="master-password-error" role={wrong ? 'alert' : undefined} className="mt-2.5 text-[13px] empty:hidden text-pretty text-danger-ink">
              {wrong}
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
        {!coding && !recovering && (
          <div className="mt-4 flex flex-col items-center gap-2">
            {standard && refused && usage.has_code && (
              <Button variant={usage.has_password ? 'secondary' : 'primary'} className="w-full" onClick={() => (useUI.setState({ error: null }), setCoding(true))}>
                {tx('Kurtarma koduyla aç')}
              </Button>
            )}
            {standard && refused && (
              <Button className="w-full" disabled={busy} onClick={() => void useUI.getState().openWithoutPassword()}>
                {tx('Yeniden dene')}
              </Button>
            )}
            {standard && refused && !usage.has_password && <StartOver />}
            <button type="button" className="min-h-6 text-xs text-ink-dim underline hover:text-ink" onClick={() => void startGuest(useUI.getState())}>
              {tx('Misafir penceresi aç')}
            </button>
          </div>
        )}
      </div>
    </main>
    </div>
  );
}
