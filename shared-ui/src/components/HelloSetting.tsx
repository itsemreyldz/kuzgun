// "Windows Hello ile aç": the master password is asked once to turn it on.

import { tx } from '../lib/lang';
import { useEffect, useState, type FormEvent } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import type { HelloStatus } from '../lib/types';
import { Button, Field, Switch } from './ui';

export function HelloSetting() {
  const [status, setStatus] = useState<HelloStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const say = useUI((s) => s.showToast);

  useEffect(() => {
    void bridge.helloStatus().then(setStatus, () => setStatus(null));
  }, []);

  if (!status) return null;
  if (!status.supported) {
    return (
      <p className="py-2 text-xs text-ink-dim">
        {tx('Bu bilgisayarda Windows Hello kurulu değil. Windows ayarlarından PIN, parmak izi veya yüz tanıma eklerseniz kasayı onunla da açabilirsiniz.')}
      </p>
    );
  }

  const complain = (e: unknown) => {
    const err = toCmdError(e);
    setError(errorText(err.code, err.message));
  };

  const toggle = (on: boolean) => {
    setError(null);
    setPassword('');
    if (on) return setAsking(true);
    setAsking(false);
    if (status.enabled) void bridge.helloDisable().then(() => setStatus({ ...status, enabled: false }), complain);
  };

  const enable = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await bridge.helloEnable(password);
      setStatus({ ...status, enabled: true });
      setAsking(false);
      setPassword('');
      say(tx('Kasa artık Windows Hello ile de açılabilir.'));
    } catch (err) {
      complain(err);
    }
  };

  return (
    <>
      <Switch
        label={tx('Parmak izi, yüz veya PIN ile aç')}
        description={tx('Kasayı ana parola yazmadan, Windows\'un kendi doğrulamasıyla açar. Bu yolla her zaman asıl kasa açılır.')}
        checked={status.enabled || asking}
        onChange={toggle}
      />
      {asking && (
        <form onSubmit={enable} className="flex flex-col gap-2 py-2">
          <Field label={tx('Onay için ana parolanız')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
          <Button type="submit" variant="primary" disabled={!password}>
            {tx('Windows Hello\'yu aç')}
          </Button>
        </form>
      )}
    </>
  );
}
