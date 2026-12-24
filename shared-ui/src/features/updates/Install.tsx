// Installs an update, after naming what the restart would lose.
import { useState } from 'react';
import { Button, Modal } from '../../components/ui';
import { tx } from '../../lib/lang';
import { unsaved } from '../../lib/unsaved';
import { useUI } from '../../store';

/** The one way on from here: fetch it, install it, or (for a folder that is copied about) its download page. */
export function Forward() {
  const { stage, version } = useUI((s) => s.updater);
  const portable = useUI((s) => s.info?.portable ?? false);
  const [losses, setLosses] = useState<string[]>([]);
  const ui = useUI.getState();
  if (!version || !['found', 'ready', 'failed'].includes(stage)) return null;
  if (portable) {
    return (
      <Button variant="primary" onClick={() => ui.openReleases()}>
        {tx('İndirme sayfasını aç')}
      </Button>
    );
  }
  if (stage !== 'ready') {
    return (
      <Button variant="primary" onClick={() => void ui.downloadUpdate()}>
        {stage === 'failed' ? tx('Yeniden dene') : tx('Şimdi güncelle')}
      </Button>
    );
  }
  const install = () => {
    setLosses([]);
    void ui.installUpdate(version);
  };
  const ask = () => {
    const lost = unsaved();
    if (lost.length) setLosses(lost);
    else install();
  };
  return (
    <>
      <Button variant="primary" onClick={ask}>
        {tx('Yeniden başlat ve güncelle')}
      </Button>
      {losses.length > 0 && (
        <Modal title={tx('Önce bunlara bakın')} description={tx('Güncelleme KUZGUN’u kapatıp yeniden açar. Şunlar kaybolur:')} onClose={() => setLosses([])}>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px]">
            {losses.map((l) => (
              <li key={l} className="break-words">
                {l}
              </li>
            ))}
          </ul>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="danger" onClick={install}>
              {tx('Yine de güncelle')}
            </Button>
            <Button variant="primary" onClick={() => setLosses([])}>
              {tx('Vazgeç')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** The download as it happens. Its length is known from the signed manifest; checking and installing have none. */
export function Progress() {
  const { stage, received, size } = useUI((s) => s.updater);
  if (!['checking', 'downloading', 'verifying', 'installing'].includes(stage)) return null;
  const share = stage === 'downloading' && size ? Math.min(100, Math.floor((received / size) * 100)) : null;
  return (
    <div className="kz-progress flex items-center gap-3">
      <div
        role="progressbar"
        aria-label={tx('Güncelleme durumu')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={share ?? undefined}
        data-open={share === null || undefined}
        className="kz-progress-track h-1.5 min-w-0 flex-1 overflow-hidden rounded-full"
      >
        <span className="kz-progress-fill block h-full rounded-full bg-accent" style={share === null ? undefined : { width: `${share}%` }} />
      </div>
      {share !== null && <span className="w-9 shrink-0 text-right text-xs tabular-nums">%{share}</span>}
    </div>
  );
}
