// The trap hunter: what on this page is built to push the reader.

import { useEffect, useState } from 'react';
import { tx, mark } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button } from '../../components/ui';
import { complain } from './AddonsDrawer';
import { useWebTab } from './state';

const KINDS: Record<string, string> = {
  preticked: mark('Sizin yerinize işaretlenmiş kutu'),
  countdown: mark('Geri sayım baskısı'),
  scarcity: mark('"Tükeniyor" baskısı'),
  renewal: mark('Kendiliğinden yenilenen ödeme'),
  shaming: mark('Suçluluk uyandıran "hayır" düğmesi'),
};

interface Finding {
  kind: string;
  text: string;
}

export default function Traps() {
  const tab = useWebTab();
  const [found, setFound] = useState<Finding[] | null>(null);
  // What was found belongs to the page it was found on.
  useEffect(() => setFound(null), [tab?.url]);

  return (
    <div className="space-y-3">
      <Button className="w-full" variant="primary" disabled={!tab} onClick={() => tab && void bridge.addonRead(tab.id, 'traps').then((r) => setFound(r as Finding[]), complain)}>
        {tx('Bu sayfayı tara')}
      </Button>
      {found && found.length === 0 && (
        <p role="status" className="text-[13px] text-ink-dim">
          {tx('Bilinen kalıplardan biri görülmedi. Bu, sayfanın dürüst olduğunu kanıtlamaz.')}
        </p>
      )}
      {found && found.length > 0 && (
        <ul aria-label={tx('Bulunanlar')} className="space-y-2">
          {found.map((f) => (
            <li key={`${f.kind}\n${f.text}`} className="rounded-md border border-warn/50 p-2">
              <p className="text-xs font-medium text-warn">{tx(KINDS[f.kind] ?? f.kind)}</p>
              <p className="text-xs break-words text-ink-dim">{f.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
