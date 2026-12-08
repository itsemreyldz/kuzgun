// The leak check: saved passwords against known breaches, by k-anonymity.

import { useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button } from '../../components/ui';
import { useUI } from '../../store';
import { complain } from './AddonsDrawer';
import type { LeakReport } from './types';
import type { HealthIssue } from '../../lib/types';

export default function Leaks() {
  const [report, setReport] = useState<LeakReport | null>(null);
  const [weak, setWeak] = useState<HealthIssue[]>([]);
  const [busy, setBusy] = useState(false);

  const check = async () => {
    setBusy(true);
    try {
      setWeak(await bridge.passwordsHealth());
      setReport(await bridge.addonLeaks());
    } catch (e) {
      complain(e);
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-dim">{tx('Parolanızın özetinin yalnız ilk 5 karakteri api.pwnedpasswords.com’a gider; eşleştirme burada yapılır.')}</p>
      <Button className="w-full" variant="primary" disabled={busy} onClick={() => void check()}>
        {busy ? tx('Denetleniyor…') : tx('Kayıtlı parolaları denetle')}
      </Button>
      {report && (
        <>
          <p role="status" className={`text-[13px] ${report.found.length ? 'text-warn' : 'text-accent'}`}>
            {report.found.length ? tx('{0} parola bilinen sızıntılarda görülmüş.', report.found.length) : tx('{0} parolanın hiçbiri bilinen sızıntılarda görülmedi.', report.checked)}
          </p>
          {report.unchecked > 0 && <p className="text-xs text-warn">{tx('{0} parola denetlenemedi.', report.unchecked)}</p>}
          <ul aria-label={tx('Sızmış parolalar')} className="space-y-1">
            {report.found.map((f) => (
              <li key={f.id} className="rounded-md border border-ghost/50 p-2 text-xs">
                <p className="font-medium">
                  {f.title} {f.username && <span className="text-ink-faint">{f.username}</span>}
                </p>
                <p className="text-danger-ink">{tx('Sızıntılarda {0} kez görülmüş: değiştirin.', f.seen.toLocaleString())}</p>
              </li>
            ))}
          </ul>
          {weak.length > 0 && (
            <p className="text-xs text-ink-dim">
              {tx('{0} kayıtta zayıf veya yinelenen parola var.', weak.length)}{' '}
              <button type="button" className="cursor-pointer text-accent underline" onClick={() => useUI.getState().setPanel('passwords')}>
                {tx('Parolalar')}
              </button>
            </p>
          )}
        </>
      )}
    </div>
  );
}
