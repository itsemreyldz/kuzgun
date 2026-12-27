// The decoy password and the list of snoozed tabs, inside Settings.

import { tx, locale } from '../lib/lang';
import { useEffect, useState, type FormEvent } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { passwordStrength } from '../lib/password';
import { Button, Field } from './ui';

export function DecoyVault() {
  const [exists, setExists] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const say = (m: string) => useUI.getState().showToast(m);
  useEffect(() => {
    void bridge.decoyStatus().then(setExists, () => {});
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await bridge.decoySet(password);
      setPassword('');
      setExists(true);
      say(tx('İkinci parola hazır. Kilit ekranında onu girince sıradan kasa açılır.'));
    } catch {
      say(tx('İkinci parola kaydedilemedi: ana parolanızdan farklı olmalı.'));
    }
    setBusy(false);
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-2 py-2">
      <p className="text-[13px] font-medium">{tx('Zorlama altında ikinci parola')}</p>
      <p className="text-xs text-ink-dim">
        {tx('İkinci parola, yalnız sıradan yer imleri olan ayrı bir kasa açar. Diski inceleyen biri ikinci kasayı görebilir.')}
      </p>
      <Field
        label={exists ? tx('Yeni ikinci parola') : tx('İkinci parola')}
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        hint={tx('En az 10 karakter')}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !passwordStrength(password).ok}>
          {exists ? tx('Değiştir') : tx('İkinci parolayı kur')}
        </Button>
        {exists && (
          <Button
            variant="quiet"
            onClick={() => void bridge.decoyRemove().then(() => (setExists(false), say(tx('İkinci kasa silindi.'))), () => say(tx('Silinemedi.')))}
          >
            {tx('İkinci kasayı sil')}
          </Button>
        )}
      </div>
    </form>
  );
}

export function SnoozedList() {
  const snoozed = useUI((s) => s.vault?.data.snoozed ?? []);
  if (!snoozed.length) return <p className="py-3 text-xs text-ink-dim">{tx('Ertelenmiş sekme yok.')}</p>;
  return (
    <ul className="divide-y divide-line px-4">
      {snoozed.map((t) => (
        <li key={t.id} className="flex min-h-11 items-center gap-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px]">{t.title}</span>
            <span className="telemetry block text-ink-faint">
              {new Date(t.wake_ms).toLocaleString(locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
            </span>
          </span>
          <Button variant="quiet" onClick={() => void useUI.getState().cancelSnooze(t.id)} aria-label={tx('{0} ertelemesini sil', t.title)}>
            {tx('Sil')}
          </Button>
        </li>
      ))}
    </ul>
  );
}
