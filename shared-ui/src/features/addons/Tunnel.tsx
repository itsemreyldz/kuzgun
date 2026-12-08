// Tab tunnels: proxies you run or trust, and which tab or work space uses which.

import { useState, type FormEvent } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { panes } from '../../lib/panes';
import { spaceOf } from '../../lib/spaces';
import { Button, Field, inputClass } from '../../components/ui';
import { useUI } from '../../store';
import { complain } from './AddonsDrawer';
import { keep, useAddons, useWebTab } from './state';
import { setSpaceTunnel, setTabTunnel, spaceTunnel } from './tunnelRoute';
import type { Tunnel as Entry } from './types';

const TOR: [string, string][] = [
  ['Tor', 'socks5://127.0.0.1:9050'],
  ['Tor Browser', 'socks5://127.0.0.1:9150'],
];

export default function Tunnel() {
  const tunnels = useAddons((s) => s.data?.tunnels) ?? [];
  const tab = useWebTab();
  const space = useUI((s) => s.space);
  const own = useUI((s) => s.tabs.find((t) => t.id === tab?.id)?.tunnel) ?? '';
  const ofSpace = useUI(spaceTunnel) ?? '';
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');

  const save = (next: Entry[]) =>
    bridge.addonTunnelsSet(next).then(
      (data) => {
        keep(data);
        panes.invalidate();
        return true;
      },
      (e) => {
        complain(e);
        return false;
      },
    );
  const add = (entryName: string, entryAddress: string) =>
    save([...tunnels, { id: Math.random().toString(36).slice(2, 10), name: entryName, address: entryAddress }]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await add(name, address)) {
      setName('');
      setAddress('');
    }
  };

  const options = (none: string, chosen: string) => (
    <>
      <option value="">{none}</option>
      {tunnels.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
      {chosen && !tunnels.some((t) => t.id === chosen) && <option value={chosen}>{tx('Silinmiş tünel')}</option>}
    </>
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-dim">{tx('Tünelli sayfa ya vekilden geçer ya hiç açılmaz. Oturumu ayrıdır ve her açılışta silinir.')}</p>
      {tab && (
        <label className="block space-y-1 text-xs">
          <span>{tx('Bu sekme')}</span>
          <select aria-label={tx('Bu sekme')} value={own} onChange={(e) => setTabTunnel(tab.id, e.target.value)} className={inputClass}>
            {options(tx('Çalışma alanına uy'), own)}
          </select>
        </label>
      )}
      <label className="block space-y-1 text-xs">
        <span>{tx('Çalışma alanı: {0}', tx(spaceOf(space).label))}</span>
        <select aria-label={tx('Çalışma alanının tüneli')} value={ofSpace} onChange={(e) => void setSpaceTunnel(e.target.value).catch(complain)} className={inputClass}>
          {options(tx('Tünel yok'), ofSpace)}
        </select>
      </label>
      <ul aria-label={tx('Tüneller')} className="space-y-1 border-t border-line pt-3">
        {tunnels.map((t) => (
          <li key={t.id} className="flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate">
              {t.name} <span className="font-mono text-ink-faint">{t.address}</span>
            </span>
            <Button variant="quiet" aria-label={tx('Sil: {0}', t.name)} onClick={() => void save(tunnels.filter((x) => x.id !== t.id))}>
              {tx('Sil')}
            </Button>
          </li>
        ))}
      </ul>
      <form className="space-y-2" onSubmit={(e) => void submit(e)}>
        <Field label={tx('Tünel adı')} value={name} onChange={(e) => setName(e.target.value)} />
        <Field label={tx('Vekil adresi (socks5://sunucu:kapı)')} value={address} onChange={(e) => setAddress(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!name.trim() || !address.trim()}>
            {tx('Tünel ekle')}
          </Button>
          {TOR.filter(([, a]) => !tunnels.some((t) => t.address === a)).map(([n, a]) => (
            <Button key={a} variant="quiet" onClick={() => void add(n, a)}>
              {tx('{0} ekle', n)}
            </Button>
          ))}
        </div>
      </form>
      <p className="text-xs text-ink-faint">{tx('Tor’u siz çalıştırırsınız (köprüler Tor’da ayarlanır). Parola isteyen vekil desteklenmez.')}</p>
      <p className="text-xs text-ink-faint">{tx('Yalnız sayfa trafiği tünellenir; KUZGUN’un kendi istekleri (akışlar, güncelleme) tünellenmez.')}</p>
    </div>
  );
}
