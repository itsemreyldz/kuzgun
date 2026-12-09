// When the vault locks itself. "Session" lets it open without the password (also after
// a restart): the master password is asked once to turn that on, so that nobody at an
// unlocked computer can add their own way in.

import { useState, type FormEvent } from 'react';
import { Button, Field, inputClass } from '../../components/ui';
import { toCmdError, bridge } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { tx } from '../../lib/lang';
import type { AutoLock } from '../../lib/types';
import { useUI } from '../../store';

const CHOICES: [AutoLock, () => string][] = [
  ['session', () => tx('Kilit kapalı (şifresiz oturum)')],
  ['5m', () => tx('{0} dakika', 5)],
  ['15m', () => tx('{0} dakika', 15)],
  ['30m', () => tx('{0} dakika', 30)],
  ['1h', () => tx('1 saat')],
  ['on_close', () => tx('Uygulama kapanınca')],
];

export function AutoLockSetting() {
  const settings = useUI((s) => s.vault?.data.settings);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  if (!settings) return null;

  const choose = (value: AutoLock) => {
    setError(null);
    setPassword('');
    if (value === 'session' && settings.auto_lock !== 'session') return setAsking(true);
    setAsking(false);
    void useUI.getState().saveSettings({ ...settings, auto_lock: value });
  };

  const enable = async (e: FormEvent) => {
    e.preventDefault();
    setWaiting(true);
    try {
      await bridge.sessionEnable(password);
      await useUI.getState().saveSettings({ ...settings, auto_lock: 'session' });
      setAsking(false);
      setPassword('');
    } catch (err) {
      const c = toCmdError(err);
      setError(errorText(c.code, c.message));
    } finally {
      setWaiting(false);
    }
  };

  return (
    <>
      <label className="flex min-h-11 items-center justify-between gap-4 py-1.5 text-[13px] font-medium">
        <span className="min-w-0">
          {tx('Otomatik kilit')}
          <span className="block text-xs font-normal text-ink-dim">{tx('Kasanın kendiliğinden kilitlenmesi: bilgisayarı kullanmadığınız süre')}</span>
        </span>
        <select value={asking ? 'session' : settings.auto_lock} onChange={(e) => choose(e.target.value as AutoLock)} className={`${inputClass} !w-52 shrink-0`}>
          {CHOICES.map(([value, label]) => (
            <option key={value} value={value}>
              {label()}
            </option>
          ))}
        </select>
      </label>
      {settings.auto_lock === 'session' && !asking && (
        <p className="pb-2 text-xs leading-relaxed text-ink-dim">{tx('Bu bilgisayarda Windows hesabınızla oturum açan herkes kasayı parolasız açabilir.')} {tx('Kasayı elle kilitleyince parola bir kez daha sorulur.')}</p>
      )}
      {asking && (
        <form onSubmit={enable} className="flex flex-col gap-2 py-2">
          <p className="text-xs leading-relaxed text-warn">{tx('Bu bilgisayarda Windows hesabınızla oturum açan herkes kasayı parolasız açabilir.')} {tx('Kasayı elle kilitleyince parola bir kez daha sorulur.')}</p>
          <Field label={tx('Onay için ana parolanız')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
          <Button type="submit" variant="primary" disabled={!password || waiting}>
            {tx('Şifresiz oturumu aç')}
          </Button>
        </form>
      )}
    </>
  );
}
