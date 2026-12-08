// A forgotten master password: enter enough recovery parts and choose a new one.

import { useState, type FormEvent } from 'react';
import { errorText } from '../i18n';
import { tx } from '../lib/lang';
import { passwordStrength } from '../lib/password';
import { useUI } from '../store';
import { Button, Field } from './ui';

export function SharesRecover({ needed, onBack }: { needed: number; onBack: () => void }) {
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);
  const [parts, setParts] = useState<string[]>(() => Array.from({ length: needed }, () => ''));
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const ready = !busy && parts.every((p) => p.trim()) && passwordStrength(password).ok && password === again;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) void useUI.getState().recoverWithShares(parts, password);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      {parts.map((part, i) => (
        <Field
          key={i}
          label={tx('Parça {0}', i + 1)}
          autoComplete="off"
          spellCheck={false}
          autoFocus={i === 0}
          value={part}
          onChange={(e) => setParts(parts.map((p, at) => (at === i ? e.target.value : p)))}
        />
      ))}
      <Field label={tx('Yeni ana parola')} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <Field
        label={tx('Yeni ana parola (tekrar)')}
        type="password"
        autoComplete="new-password"
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        error={error ? errorText(error.code, error.message) : null}
      />
      <Button type="submit" variant="primary" disabled={!ready}>
        {busy ? tx('Açılıyor…') : tx('Aç ve parolayı değiştir')}
      </Button>
      <Button onClick={onBack} disabled={busy}>
        {tx('Geri')}
      </Button>
    </form>
  );
}
