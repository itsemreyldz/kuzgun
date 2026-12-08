// Settings → application: the version, a manual check, the channel and the way back.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button, Modal } from '../../components/ui';
import { useUI } from '../../store';
import { DownloadProgress } from './Progress';

interface Previous {
  version: string;
  restores_vault: boolean;
}

function Channel() {
  const settings = useUI((s) => s.vault?.data.settings);
  if (!settings) return null;
  const choose = (beta: boolean) => void useUI.getState().saveSettings({ ...settings, beta_channel: beta });
  return (
    <div role="radiogroup" aria-label={tx('Güncelleme kanalı')} className="flex items-center gap-4 text-[13px]">
      <span className="text-ink-dim">{tx('Güncelleme kanalı')}</span>
      {([['Stable', false], ['Beta', true]] as const).map(([name, beta]) => (
        <label key={name} className="flex cursor-pointer items-center gap-1.5">
          <input type="radio" name="channel" className="accent-accent" checked={!!settings.beta_channel === beta} onChange={() => choose(beta)} />
          {name}
        </label>
      ))}
    </div>
  );
}

function Back() {
  const [previous, setPrevious] = useState<Previous | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void bridge.appPreviousVersion().then(setPrevious, () => {});
  }, []);
  if (!previous) return null;
  const go = async () => {
    setBusy(true);
    await useUI.getState().rollback();
    // Only reached if it did not work.
    setBusy(false);
    setAsking(false);
  };
  return (
    <>
      <Button variant="quiet" onClick={() => setAsking(true)}>
        {tx('Önceki sürüme dön (v{0})', previous.version)}
      </Button>
      {asking && (
        <Modal
          title={tx('Önceki sürüme dön (v{0})', previous.version)}
          description={
            previous.restores_vault
              ? tx('Kasa güncellemeden önceki haline döner; sonradan eklediğiniz kayıtlar yeni sürümün yedeğinde kalır.')
              : tx('O sürümün imzalı kurulumu indirilip kurulur. Kasanız aynen kalır.')
          }
          onClose={() => !busy && setAsking(false)}
        >
          <div className="mt-4 flex items-center justify-end gap-2">
            <DownloadProgress />
            <Button variant="quiet" disabled={busy} onClick={() => setAsking(false)}>
              {tx('Vazgeç')}
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void go()}>
              {tx('Dön ve yeniden başlat')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function UpdateSettings() {
  const info = useUI((s) => s.info);
  const update = useUI((s) => s.update);
  return (
    <div className="space-y-2 py-2">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <span className="telemetry text-ink-faint">
          v{info?.version}
          {info?.portable ? ' • PORTABLE' : ''}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <DownloadProgress />
          {update && <span className="text-xs text-ink-dim">{tx('Yeni sürüm: {0}', update.version)}</span>}
          <Button onClick={() => void useUI.getState().checkUpdates()}>{tx('Güncellemeleri denetle')}</Button>
        </div>
      </div>
      <Channel />
      <Back />
    </div>
  );
}
