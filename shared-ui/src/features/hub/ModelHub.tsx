// The model hub: what this computer can carry, fetching a model, running it.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { bridge, toCmdError, type HubStatus } from '../../lib/bridge';
import { errorText } from '../../i18n';
import { Button } from '../../components/ui';

const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);
const gigabytes = (megabytes: number) => Math.round(megabytes / 1024);

export default function ModelHub({ onChange }: { onChange: () => void }) {
  const [hub, setHub] = useState<HubStatus | null>(null);
  const [progress, setProgress] = useState<{ id: string; done: number; total: number } | null>(null);
  const [starting, setStarting] = useState('');
  const [error, setError] = useState('');

  const refresh = () => bridge.hubStatus().then(setHub, () => {});
  useEffect(() => {
    void refresh();
    const unlisten = bridge.onHub(setProgress);
    return () => void unlisten.then((stop) => stop());
  }, []);

  const run = async (job: () => Promise<HubStatus>) => {
    setError('');
    try {
      setHub(await job());
      onChange();
    } catch (e) {
      const err = toCmdError(e);
      // Stopping is what the user asked for.
      if (err.code !== 'cancelled') setError(errorText(err.code, err.message));
      await refresh();
    } finally {
      setProgress(null);
      setStarting('');
    }
  };

  const download = (id: string) => {
    setHub((h) => h && { ...h, fetching: id });
    void run(() => bridge.hubDownload(id));
  };

  if (!hub) return null;
  const { hardware } = hub;
  return (
    <div className="mt-2 flex flex-col gap-2" data-testid="model-hub">
      <p className="text-xs text-ink-dim">
        {hardware.vram_mb >= 2048
          ? tx('Bu bilgisayar: {0} GB bellek, {1} çekirdek, {2} GB ekran kartı belleği.', gigabytes(hardware.ram_mb), hardware.cores, gigabytes(hardware.vram_mb))
          : tx('Bu bilgisayar: {0} GB bellek, {1} çekirdek. Modeller işlemcide çalışır.', gigabytes(hardware.ram_mb), hardware.cores)}
      </p>
      <ul className="flex flex-col gap-1.5">
        {hub.models.map((m) => {
          const fetching = hub.fetching === m.id;
          const share = fetching && progress?.id === m.id ? Math.floor((100 * progress.done) / progress.total) : null;
          return (
            <li key={m.id} className="rounded-md border border-line p-2">
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] font-medium">{m.name}</span>
                <span className="telemetry text-ink-faint">{`${size(m.bytes)} · ${m.license}`}</span>
              </div>
              <p className={`text-xs ${m.fit === 'good' ? 'text-ink-dim' : 'text-warn'}`}>
                {hub.recommended === m.id && <span className="text-accent">{tx('Bu bilgisayar için önerilen.')} </span>}
                {m.fit === 'slow' ? tx('Bu bilgisayarda yavaş yanıt verir.') : m.fit === 'too_big' ? tx('Bu bilgisayarın belleği yetmeyebilir.') : ''}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {hub.running === m.id ? (
                  <Button onClick={() => void run(bridge.hubStop)}>{tx('Durdur')}</Button>
                ) : m.ready ? (
                  <Button
                    variant="primary"
                    disabled={!!starting}
                    onClick={() => {
                      setStarting(m.id);
                      void run(() => bridge.hubStart(m.id));
                    }}
                  >
                    {starting === m.id ? tx('Yükleniyor…') : tx('Çalıştır')}
                  </Button>
                ) : fetching ? (
                  <>
                    <progress aria-label={tx('{0} indiriliyor', m.name)} max={100} value={share ?? undefined} className="h-1.5 flex-1 accent-accent" />
                    <span className="telemetry">{share === null ? '…' : `%${share}`}</span>
                    <Button onClick={() => void bridge.hubCancel()}>{tx('İndirmeyi durdur')}</Button>
                  </>
                ) : (
                  <Button disabled={!!hub.fetching} onClick={() => download(m.id)}>
                    {m.have > 0 ? tx('İndirmeyi sürdür') : tx('İndir ({0})', size(m.bytes + hub.engine_bytes))}
                  </Button>
                )}
                {(m.ready || (m.have > 0 && !fetching)) && (
                  <Button variant="quiet" onClick={() => void run(() => bridge.hubDelete(m.id))}>
                    {tx('Sil')}
                  </Button>
                )}
                {hub.running === m.id && <span className="telemetry text-accent">{tx('ÇALIŞIYOR')}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-xs text-panic">
          {error}
        </p>
      )}
      <p className="text-xs text-ink-faint">{tx('Dosyalar huggingface.co ve github.com’dan iner, SHA-256 ile doğrulanır; model yalnız burada çalışır.')}</p>
    </div>
  );
}
