// The lock screen of a vault that opens by itself: one button. Where Windows does not give the key,
// the password (if the vault has one) or the recovery code.
import { useState, type FormEvent } from 'react';
import { Button, Field } from '../../components/ui';
import { errorText } from '../../i18n';
import { bridge, toCmdError } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { NewPassword } from './NewPassword';

export function OpenButton() {
  const busy = useUI((s) => s.busy);
  return (
    <div className="flex flex-col gap-3">
      <Button variant="primary" autoFocus disabled={busy} className="min-h-11 text-[15px]" onClick={() => void useUI.getState().openWithoutPassword()}>
        {busy ? tx('Açılıyor…') : tx('KUZGUN’u aç')}
      </Button>
      <p className="text-xs leading-relaxed text-pretty text-ink-dim">{tx('Standart kullanımda parola sorulmaz: bu Windows hesabını kullanan herkes açabilir.')}</p>
    </div>
  );
}

/** Written on paper, typed by hand: spaces, dashes and letter case do not matter to the shell. */
export function CodeForm({ onBack }: { onBack: () => void }) {
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);
  const offered = useUI((s) => s.usage?.offered !== false);
  const [code, setCode] = useState('');
  const [own, setOwn] = useState(!offered);
  const ready = code.replace(/[^0-9a-z]/gi, '').length === 32;
  const open = (password: string | null) => ready && !busy && void useUI.getState().recoverWithCode(code, password);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    open(null);
  };
  const said = error ? errorText(error.code, error.message) : null;
  return (
    <div className="flex flex-col gap-3 text-left">
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field label={tx('Kurtarma kodu')} autoFocus autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} hint={tx('32 harf ve rakam; tireler önemli değildir.')} error={own ? null : said} />
        {offered && (
          <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} className="h-4 w-4 accent-[var(--kz-accent)]" />
            {tx('Bundan sonra ana parola sorulsun')}
          </label>
        )}
        {!own && (
          <Button type="submit" variant="primary" disabled={!ready || busy}>
            {busy ? tx('Açılıyor…') : tx('Kasayı aç')}
          </Button>
        )}
      </form>
      {own && <NewPassword label={tx('Kasayı aç')} busy={busy} error={said} done={open} />}
      <Button onClick={onBack} disabled={busy}>{tx('Geri')}</Button>
    </div>
  );
}

/** Nothing opens this vault here and the code is lost: it is kept aside, and KUZGUN can be used again. */
export function StartOver() {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = () =>
    void bridge.usageSetAside().then(
      () => useUI.setState({ phase: 'onboarding', error: null, usage: null }),
      (e) => {
        const err = toCmdError(e);
        setError(errorText(err.code, err.message));
      },
    );
  if (!asking) {
    return (
      <button type="button" className="min-h-6 text-xs text-ink-dim underline hover:text-ink" onClick={() => setAsking(true)}>
        {tx('Kodum yok: yeni kasayla başla')}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-3 text-[13px] leading-relaxed">
      <p className="text-pretty text-ink-dim">{tx('Bu kasa silinmez, kenara ayrılır; kendi Windows hesabında veya koduyla yine açılabilir.')} {tx('Yeni kasa boş başlar; yedek paketinizi geri yükleyebilirsiniz.')}</p>
      {error && <p role="alert" className="text-danger-ink">{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button onClick={() => setAsking(false)}>{tx('Vazgeç')}</Button>
        <Button variant="primary" onClick={go}>{tx('Yeni kasayla başla')}</Button>
      </div>
    </div>
  );
}
