// Two boxes for a new master password; `done` gets it only when it is strong enough and typed twice alike.
import { useState, type FormEvent } from 'react';
import { Button, Field } from '../../components/ui';
import { tx } from '../../lib/lang';
import { passwordStrength } from '../../lib/password';

export function NewPassword({ label, busy, error, done }: { label: string; busy: boolean; error: string | null; done: (password: string) => void }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const ready = !busy && passwordStrength(password).ok && password === again;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) done(password);
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <Field label={tx('Yeni ana parola')} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint={tx('En az 10 karakter. Uzun bir cümle en iyisidir.')} />
      <Field label={tx('Yeni ana parola (tekrar)')} type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} error={again && password !== again ? tx('Parolalar eşleşmiyor.') : error} />
      <Button type="submit" variant="primary" disabled={!ready}>
        {busy ? tx('Bekleyin…') : label}
      </Button>
    </form>
  );
}
