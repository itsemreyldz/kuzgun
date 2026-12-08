// First run on a new computer: bring the vault back from a recovery package.

import { tx } from '../lib/lang';
import { useState, type FormEvent } from 'react';
import { useUI } from '../store';
import { bridge } from '../lib/bridge';
import { errorText } from '../i18n';
import { Button, Field } from './ui';

export function RestorePackage() {
  const [path, setPath] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const busy = useUI((s) => s.busy);
  const error = useUI((s) => s.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (path && password) void useUI.getState().restoreVault(path, password);
  };

  return (
    <form onSubmit={submit} className="mt-6 border-t border-line pt-4">
      <p className="mb-2 text-[13px] text-ink-dim">{tx('Başka bilgisayardan mı geliyorsunuz? .kuzgun-vault dosyanız veya paketinizle kasanızı geri getirin.')}</p>
      <Button variant="quiet" onClick={() => void bridge.recoveryPick().then((p) => p && setPath(p), () => {})}>
        {tx('Kurtarma paketinden geri yükle')}
      </Button>
      {path && (
        <div className="mt-3 flex flex-col gap-2">
          <p className="break-all text-xs text-ink-faint">{path}</p>
          <Field
            label={tx('Paket parolası')}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={error ? errorText(error.code, error.message) : null}
          />
          <p className="text-xs text-ink-dim">{tx('Geri yüklenen kasanın ana parolası da bu olur.')}</p>
          <Button type="submit" variant="primary" disabled={!password || busy}>
            {busy ? tx('Geri yükleniyor…') : tx('Kasayı geri yükle')}
          </Button>
        </div>
      )}
    </form>
  );
}
