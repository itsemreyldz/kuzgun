// Other people's tools and themes: what is installed, loading a file, and the store.

import { useEffect, useState, type ChangeEvent } from 'react';
import { Button } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import type { VaultView } from '../../lib/types';
import { useUI, vaultTurn } from '../../store';
import { complain } from './AddonsDrawer';
import type { SdkEntry, SdkMeta } from './sdkTypes';
import { ToolRunner } from './ToolRunner';

/** What the user is asked to agree to before anything is added. */
function Consent({ meta, text, onDone }: { meta: SdkMeta; text: string; onDone: (installed: boolean) => void }) {
  const install = () => {
    const keep = vaultTurn();
    void bridge.sdkInstall(text).then((view) => {
      if (!keep(view)) return;
      useUI.getState().adoptVault(view);
      onDone(true);
    }, complain);
  };
  return (
    <section aria-label={tx('Yükleme onayı')} className="space-y-1.5 rounded-md border border-accent p-2.5 text-xs">
      <p className="text-sm font-medium">
        {meta.name} {meta.version}
      </p>
      <p className="text-ink-dim">
        {meta.author} — {meta.description}
      </p>
      <p>
        {meta.kind === 'theme'
          ? tx('Yalnız arayüzün renklerini değiştirir.')
          : meta.reads.includes('page')
            ? tx('Çalıştırdığınızda açık sayfanın yazısını okur. İnternete ve dosyalarınıza erişemez.')
            : tx('Yalnız yazdıklarınızı alır. İnternete ve dosyalarınıza erişemez.')}
      </p>
      <div className="flex gap-2">
        <Button variant="primary" onClick={install}>
          {tx('Yükle')}
        </Button>
        <Button onClick={() => onDone(false)}>{tx('Vazgeç')}</Button>
      </div>
    </section>
  );
}

export default function Store() {
  const [installed, setInstalled] = useState<SdkMeta[]>([]);
  const [listed, setListed] = useState<SdkEntry[] | null>(null);
  const [asking, setAsking] = useState<{ meta: SdkMeta; text: string } | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const look = useUI((s) => s.vault?.data.addons?.look?.id);

  const load = () => bridge.sdkList().then(setInstalled, complain);
  useEffect(() => void load(), []);

  const adopt = () => {
    const keep = vaultTurn();
    return (view: VaultView) => {
      if (!keep(view)) return;
      useUI.getState().adoptVault(view);
      void load();
    };
  };

  const consider = (text: string) => bridge.sdkCheck(text).then((meta) => setAsking({ meta, text }), complain);

  const fromFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    // The shell refuses larger ones; no need to read them first.
    if (file && file.size <= 512 * 1024) void file.text().then(consider);
    else if (file) useUI.getState().showToast(tx('Bu dosya bir KUZGUN paketi için çok büyük.'));
  };

  const fetchList = () => {
    setBusy(true);
    void bridge.sdkStore().then(setListed, complain).finally(() => setBusy(false));
  };

  const tool = installed.find((p) => p.id === running && p.kind === 'tool');
  if (tool) {
    return (
      <div className="space-y-2">
        <Button variant="quiet" onClick={() => setRunning(null)}>
          {tx('Yüklü paketler')}
        </Button>
        <h3 className="text-sm font-medium">{tool.name}</h3>
        <ToolRunner tool={tool} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {asking && (
        <Consent
          meta={asking.meta}
          text={asking.text}
          onDone={(done) => {
            setAsking(null);
            if (done) void load();
          }}
        />
      )}
      <ul className="space-y-2" data-testid="sdk-installed" aria-label={tx('Yüklü paketler')}>
        {installed.map((p) => (
          <li key={p.id} className="space-y-1.5 rounded-md border border-line p-2.5">
            <p className="text-sm">
              {p.name} <span className="text-xs text-ink-faint">{p.version}</span>
            </p>
            <p className="text-xs text-ink-dim">{p.description}</p>
            <div className="flex flex-wrap gap-2">
              {p.kind === 'tool' ? (
                <Button onClick={() => setRunning(p.id)}>{tx('Aç: {0}', p.name)}</Button>
              ) : (
                <Button aria-pressed={look === p.id} onClick={() => void bridge.sdkTheme(look === p.id ? '' : p.id).then(adopt(), complain)}>
                  {look === p.id ? tx('Temayı kapat') : tx('Temayı kullan')}
                </Button>
              )}
              <Button variant="quiet" onClick={() => void bridge.sdkRemove(p.id).then(adopt(), complain)}>
                {tx('Kaldır')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {!installed.length && <p className="text-xs text-ink-dim">{tx('Henüz yüklü araç veya tema yok.')}</p>}
      <label className="flex cursor-pointer flex-col gap-1 text-xs text-ink-dim">
        {tx('Paket dosyasından yükle (.json)')}
        <input type="file" accept=".json,application/json" onChange={fromFile} className="text-xs" />
      </label>
      <Button className="w-full" onClick={fetchList} disabled={busy}>
        {tx('Mağazayı getir')}
      </Button>
      <p className="text-xs text-ink-faint">{tx('Liste yalnız bu düğmeye basınca GitHub’dan istenir.')}</p>
      {listed && (
        <ul className="space-y-2" data-testid="sdk-store">
          {listed.map((e) => {
            const have = installed.find((p) => p.id === e.id);
            return (
              <li key={e.id} className="space-y-1 rounded-md border border-line p-2.5">
                <p className="text-sm">
                  {e.name} <span className="text-xs text-ink-faint">{e.kind === 'theme' ? tx('Tema') : tx('Araç')}</span>
                </p>
                <p className="text-xs text-ink-dim">{e.description}</p>
                {have?.version === e.version ? (
                  <p className="text-xs text-ink-faint">{tx('Yüklü')}</p>
                ) : (
                  <Button onClick={() => void bridge.sdkStoreGet(e.id).then(consider, complain)}>{have ? tx('Güncelle: {0}', e.name) : tx('İncele: {0}', e.name)}</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
