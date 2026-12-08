// "Parmak iziyle aç": the master password is asked once to turn it on. A Windows
// PIN is never enough.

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
  const [waiting, setWaiting] = useState(false);
  const say = useUI((s) => s.showToast);

  useEffect(() => {
    void bridge.helloStatus().then(setStatus, () => setStatus(null));
  }, []);

  if (!status) return null;
  // One that was turned on can still be turned off after its reader is gone.
  if (!status.supported && !status.enabled) {
    return (
      <p className="py-2 text-xs text-ink-dim">
        {tx('Parmak izi okuyucu bulunamadı. Hızlı açılış yalnız parmak iziyle çalışır; Windows PIN’i kabul edilmez.')}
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
    setWaiting(true);
    try {
      await bridge.helloEnable(password);
      setStatus({ ...status, enabled: true });
      setAsking(false);
      setPassword('');
      say(tx('Kasa artık parmak izinizle de açılabilir.'));
    } catch (err) {
      complain(err);
    } finally {
      setWaiting(false);
    }
  };

  return (
    <>
      <Switch
        label={tx('Parmak iziyle aç')}
        description={tx('Önce parmak iziniz, sonra Windows Hello onayı istenir; PIN tek başına yetmez. Hep asıl kasa açılır.')}
        checked={status.enabled || asking}
        onChange={toggle}
      />
      {asking && (
        <form onSubmit={enable} className="flex flex-col gap-2 py-2">
          <Field label={tx('Onay için ana parolanız')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
          <Button type="submit" variant="primary" disabled={!password || waiting}>
            {tx('Parmak iziyle açmayı etkinleştir')}
          </Button>
          {waiting && (
            <p role="status" className="text-xs text-ink-dim">
              {tx('Parmak izinizi okuyucuya dokundurun…')}
            </p>
          )}
        </form>
      )}
    </>
  );
}
