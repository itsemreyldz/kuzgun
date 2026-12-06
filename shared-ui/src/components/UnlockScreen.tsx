import { useState, type FormEvent } from 'react';
import { useUI } from '../store';
import { errorText, TAGLINE } from '../i18n';
import { LiquidAurora, SpotlightCard } from './fx';
import { Button, Field, Telemetry } from './ui';

export function UnlockScreen() {
  const unlock = useUI((s) => s.unlock);
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);
  const info = useUI((s) => s.info);
  const [pw, setPw] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pw || busy) return;
    const ok = await unlock(pw);
    setPw('');
    return ok;
  }

  return (
    <main className="relative isolate flex h-full flex-col items-center justify-center gap-6 bg-black p-4">
      <LiquidAurora opacity={0.38} className="-z-10" />
      <SpotlightCard beam className="w-full max-w-sm p-6">
        <img src="/kuzgun-icon.svg" alt="" width={56} height={56} className="mb-4" />
        <h1 className="text-2xl font-semibold tracking-tight">KUZGUN</h1>
        <p className="mb-5 text-sm text-ink-dim">{TAGLINE}</p>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field
            label="Ana parola"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            error={error ? errorText(error.code, error.message) : null}
          />
          <Button type="submit" variant="primary" disabled={!pw || busy}>
            {busy ? 'Açılıyor… (Argon2id)' : 'Kasayı aç'}
          </Button>
        </form>
      </SpotlightCard>
      <Telemetry seed={info?.data_dir ?? 'kuzgun'} blocked={0} active={false} />
    </main>
  );
}
