// The step that creates the vault: the master password, and Windows Hello if this
// computer has it.

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Button, Field } from '../../components/ui';
import { errorText, STRENGTH_HINT, STRENGTH_LABEL } from '../../i18n';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import { passwordStrength } from '../../lib/password';
import { useUI } from '../../store';

const box = 'h-4 w-4 accent-[var(--kz-accent)]';

/** `create` resolves false when the vault could not be made. */
export function VaultStep({ create }: { create: (password: string, hello: boolean) => Promise<boolean> }) {
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [ack, setAck] = useState(false);
  const [hello, setHello] = useState(false);
  const [helloThere, setHelloThere] = useState(false);

  useEffect(() => {
    void bridge.helloStatus().then((s) => setHelloThere(s.supported), () => {});
  }, []);

  const strength = useMemo(() => passwordStrength(pw), [pw]);
  const mismatch = pw2.length > 0 && pw !== pw2;
  const ready = strength.ok && pw === pw2 && ack && !busy;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (ready && !(await create(pw, hello))) setPw2('');
  };

  return (
    <form onSubmit={submit} aria-labelledby="ob-h3" noValidate className="kz-own-eye">
      <h2 id="ob-h3" className="mb-1 text-2xl font-semibold tracking-tight">
        {tx('Ana parolanızı belirleyin')}
      </h2>
      <p className="mb-4 text-sm text-ink-dim">
        {tx('Parola yalnızca bu cihazda kullanılır.')}{' '}<strong className="font-medium text-ink">{tx('Kurtarma parçası veya paketi hazırlamadıysanız, parolayı kaybedince kasa açılamaz.')}</strong>
      </p>
      <div className="flex flex-col gap-4">
        <Field
          label={tx('Ana parola')}
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          hint={tx('En az 10 karakter. Uzun bir cümle en iyisidir.')}
        />
        <div aria-live="polite">
          <div className="flex gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((n) => (
              <span key={n} className={`h-1.5 flex-1 rounded-full ${pw && strength.score >= n ? (strength.ok ? 'bg-accent' : 'bg-ghost') : 'bg-wash/10'}`} />
            ))}
          </div>
          {pw && (
            <p className="mt-1 text-xs text-ink-dim">
              <span className="font-medium text-ink">{tx(STRENGTH_LABEL[strength.score]!)}</span> — {STRENGTH_HINT[strength.hint]}
            </p>
          )}
        </div>
        <Field
          label={tx('Parolayı doğrulayın')}
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
          error={mismatch ? tx('Parolalar eşleşmiyor.') : null}
        />
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className={box} />
          {tx('Parolayı göster')}
        </label>
        {helloThere && (
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" checked={hello} onChange={(e) => setHello(e.target.checked)} className={`mt-1 ${box}`} />
            <span>
              {tx('Kasayı parmak izimle de aç')}
              <span className="block text-xs text-ink-dim">{tx('Windows PIN’i kabul edilmez; ana parola yine geçerlidir')}</span>
            </span>
          </label>
        )}
        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className={`mt-1 ${box}`} data-testid="no-recovery" />
          {tx('Parolamı kaybedersem verilerimin kurtarılamayacağını anlıyorum.')}
        </label>
      </div>
      {busy && hello && (
        <p role="status" className="text-xs text-ink-dim">
          {tx('Parmak izi istendiğinde okuyucuya dokunun.')}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-danger-ink">
          {errorText(error.code, error.message)}
        </p>
      )}
      <Button type="submit" variant="primary" className="mt-6 w-full" disabled={!ready}>
        {busy ? tx('Kasa oluşturuluyor…') : tx('Kasayı oluştur')}
      </Button>
    </form>
  );
}
