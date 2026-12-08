// The yes or no before anything changes: exactly what, where and with which words.

import { useEffect, useRef, useState } from 'react';
import { tx } from '../../lib/lang';
import { Button } from '../../components/ui';
import type { Approval } from './agent';

/** One question at a time; leaving or stopping answers no. */
export function useApproval() {
  const [pending, setPending] = useState<{ request: Approval; answer: (yes: boolean) => void } | null>(null);
  const open = useRef<((yes: boolean) => void) | null>(null);

  const refuse = () => {
    open.current?.(false);
    open.current = null;
    setPending(null);
  };
  useEffect(() => () => open.current?.(false), []);

  const approve = (request: Approval) =>
    new Promise<boolean>((resolve) => {
      const answer = (yes: boolean) => {
        open.current = null;
        setPending(null);
        resolve(yes);
      };
      open.current = answer;
      setPending({ request, answer });
    });

  return { pending, approve, refuse };
}

const question = (a: Approval) =>
  a.kind === 'open'
    ? tx('Bu adres yeni sekmede açılsın mı?')
    : a.kind === 'fill'
      ? tx('{0} sayfasındaki “{1}” kutusuna yazılsın mı?', a.site ?? '', a.label ?? '')
      : tx('{0} sayfasındaki “{1}” öğesine basılsın mı?', a.site ?? '', a.label ?? '');

export default function ApprovalCard({ request, answer }: { request: Approval; answer: (yes: boolean) => void }) {
  return (
    <div role="alertdialog" aria-label={tx('Onay gerekiyor')} className="mx-4 my-3 rounded-lg border border-warn bg-warn/10 p-3">
      <p className="telemetry text-warn">{tx('ONAY GEREKİYOR')}</p>
      <p className="mt-1 text-[13px] break-words">{question(request)}</p>
      {request.value !== undefined && <p className="mt-1 max-h-24 overflow-y-auto rounded border border-line bg-obsidian p-2 font-mono text-xs break-all">{request.value}</p>}
      {request.url && <p className="mt-1 max-h-24 overflow-y-auto font-mono text-xs break-all text-ink-dim">{request.url}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={() => answer(false)}>{tx('Reddet')}</Button>
        <Button variant="primary" onClick={() => answer(true)}>
          {tx('İzin ver')}
        </Button>
      </div>
    </div>
  );
}
