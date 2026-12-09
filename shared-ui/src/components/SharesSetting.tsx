// Emergency recovery parts: the way back in when the master password is forgotten.

import { useEffect, useState, type FormEvent } from 'react';
import { copiedShort } from '../lib/clipboard';
import { errorText } from '../i18n';
import { bridge, toCmdError } from '../lib/bridge';
import { tx } from '../lib/lang';
import type { SharesStatus } from '../lib/types';
import { useUI } from '../store';
import { Button, Field } from './ui';

const SCHEMES = [
  [2, 3],
  [3, 5],
  [2, 2],
] as const;

export function SharesSetting() {
  const [status, setStatus] = useState<SharesStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [scheme, setScheme] = useState(0);
  const [password, setPassword] = useState('');
  const [parts, setParts] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const say = useUI((s) => s.showToast);

  useEffect(() => {
    void bridge.sharesStatus().then(setStatus, () => setStatus(null));
  }, []);

  const complain = (e: unknown) => {
    const err = toCmdError(e);
    setError(errorText(err.code, err.message));
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const [needed, total] = SCHEMES[scheme]!;
    try {
      setParts(await bridge.sharesCreate(password, needed, total));
      setStatus({ needed, total });
      setPassword('');
      setAsking(false);
      setError(null);
    } catch (err) {
      complain(err);
    }
  };

  const copy = (text: string) =>
    void bridge.passwordsCopyText(text).then((seconds) => say(copiedShort(seconds)), complain);

  if (parts) {
    return (
      <div className="flex flex-col gap-2 py-2">
        <p className="text-xs text-ghost">
          {tx('Bu parçalar yalnız şimdi gösterilir. Her birini ayrı bir yerde veya güvendiğiniz ayrı kişilerde saklayın.')}
        </p>
        <ol className="flex flex-col gap-2">
          {parts.map((part, i) => (
            <li key={part} className="rounded border border-line p-2">
              <code data-testid="share" className="block select-all break-all font-mono text-xs">
                {part}
              </code>
              <div className="mt-2 flex gap-2">
                <Button onClick={() => copy(part)}>{tx('Kopyala')}</Button>
                <Button onClick={() => void bridge.textSave(`KUZGUN-parca-${i + 1}.txt`, `${part}\n`).catch(complain)}>{tx('Dosyaya kaydet')}</Button>
              </div>
            </li>
          ))}
        </ol>
        <Button variant="primary" onClick={() => setParts(null)}>
          {tx('Parçaları sakladım')}
        </Button>
        {error && <p role="alert" className="text-xs text-danger-ink">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 py-2">
      <p className="text-xs text-ink-dim">
        {status
          ? tx('Kurulu: {1} parçadan {0} tanesi yeni parola belirlemeye yeter, yalnız bu bilgisayarda.', status.needed, status.total)
          : tx('Ana parolayı unutursanız parçalarla yenisini belirlersiniz. Yalnız bu bilgisayardaki kasayı açarlar.')}
      </p>
      {asking ? (
        <form onSubmit={create} className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-ink-dim">
            {tx('Dağılım')}
            <select className="rounded border border-line bg-surface px-2 py-1.5 text-sm text-ink" value={scheme} onChange={(e) => setScheme(Number(e.target.value))}>
              {SCHEMES.map(([needed, total], i) => (
                <option key={i} value={i}>
                  {tx('{1} parçadan {0} tanesi', needed, total)}
                </option>
              ))}
            </select>
          </label>
          <Field label={tx('Onay için ana parolanız')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
          <Button type="submit" variant="primary" disabled={!password}>
            {tx('Parçaları oluştur')}
          </Button>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button onClick={() => setAsking(true)}>{status ? tx('Yeni parçalar oluştur') : tx('Parçalar oluştur')}</Button>
          {status && (
            <Button onClick={() => void bridge.sharesRemove().then(() => setStatus(null), complain)}>{tx('Parçaları geçersiz kıl')}</Button>
          )}
        </div>
      )}
    </div>
  );
}
