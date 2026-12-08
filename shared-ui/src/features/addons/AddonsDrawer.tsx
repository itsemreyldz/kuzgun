// The built-in add-ons: a list with switches, and the tool that is open.

import { lazy, Suspense, useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge, toCmdError } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { Button, Drawer, Switch } from '../../components/ui';
import { Skeleton } from '../panel/parts';
import { useUI } from '../../store';
import { CATALOG } from './catalog';
import { stopFocus } from './focusSession';
import { keep, loadAddons, useAddons } from './state';

const Store = lazy(() => import('./Store'));

export const complain = (e: unknown) => {
  const err = toCmdError(e);
  useUI.getState().showToast(errorText(err.code, err.message));
};

function List({ on }: { on: string[] }) {
  return (
    <ul className="space-y-3" data-testid="addon-list">
      {CATALOG.map((a) => (
        <li key={a.id} className="space-y-1.5 rounded-md border border-line p-2.5">
          <Switch label={tx(a.name)} description={tx(a.about)} checked={on.includes(a.id)} onChange={(v) =>
              void bridge.addonsSet(a.id, v).then((data) => {
                keep(data);
                // The shell has ended any session; the clock and the sound go too.
                if (a.id === 'focus' && !v) void stopFocus().catch(complain);
              }, complain)
            } />
          {on.includes(a.id) && (
            <Button className="w-full" onClick={() => useAddons.setState({ open: a.id })}>
              {tx('Aç: {0}', tx(a.name))}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function AddonsDrawer() {
  const data = useAddons((s) => s.data);
  const open = useAddons((s) => s.open);
  const [others, setOthers] = useState(false);
  useEffect(() => void loadAddons().catch(complain), []);
  // A switched-off add-on does not open, whoever asked.
  const tool = CATALOG.find((a) => a.id === open && data?.on.includes(a.id));

  return (
    <Drawer title={tool ? tx(tool.name) : others ? tx('Mağaza') : tx('Yerleşik eklentiler')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {tool ? (
          <>
            <Button variant="quiet" onClick={() => useAddons.setState({ open: null })}>
              {tx('Tüm eklentiler')}
            </Button>
            <Suspense fallback={<Skeleton label={tx('Yükleniyor…')} />}>
              <tool.view />
            </Suspense>
          </>
        ) : (
          <>
            <div role="tablist" aria-label={tx('Eklenti türü')} className="flex gap-2">
              {[false, true].map((store) => (
                <Button key={String(store)} role="tab" aria-selected={others === store} variant={others === store ? 'primary' : 'quiet'} className="flex-1" onClick={() => setOthers(store)}>
                  {store ? tx('Mağaza') : tx('Yerleşik')}
                </Button>
              ))}
            </div>
            {others ? (
              <Suspense fallback={<Skeleton label={tx('Yükleniyor…')} />}>
                <Store />
              </Suspense>
            ) : data ? (
              <List on={data.on} />
            ) : (
              <Skeleton label={tx('Yükleniyor…')} />
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}
