import { tx } from '../lib/lang';
import { activeTab, useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import type { DownloadItem, DownloadState } from '../lib/types';
import { Button, Drawer, Empty } from './ui';
import { DownloadIcon } from './icons';

const STATE_LABEL: Record<DownloadState, string> = {
  get active() {
    return tx('İNDİRİLİYOR');
  },
  get ready() {
    return tx('GEÇİCİ (KAPANINCA SİLİNİR)');
  },
  get saved() {
    return tx('KAYDEDİLDİ');
  },
  get failed() {
    return tx('BAŞARISIZ');
  },
  get cancelled() {
    return tx('İPTAL EDİLDİ');
  },
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} ${units[i]}`;
}

function Row({ d }: { d: DownloadItem }) {
  const act = useUI((s) => s.downloadAction);
  const page = useUI((s) => (activeTab(s)?.url?.startsWith('http') ? activeTab(s)!.id : null));
  const percent = d.total > 0 ? Math.floor((d.received / d.total) * 100) : null;
  const usable = d.state === 'ready' || d.state === 'saved';
  const upload = async () => {
    try {
      await bridge.shelfUpload(page!, d.id);
      useUI.getState().showToast(tx('{0} sayfanın yükleme kutusuna verildi.', d.file_name));
    } catch (e) {
      const err = toCmdError(e);
      useUI.getState().showToast(errorText(err.code, err.message));
    }
  };
  return (
    <li
      className={`rounded-md border border-line bg-obsidian p-2.5 ${usable ? 'cursor-grab' : ''}`}
      draggable={usable}
      title={usable ? tx('Bir sitenin yükleme kutusuna sürükleyip bırakabilirsiniz') : undefined}
      onDragStart={(e) => {
        // The system drag carries the real file; the web one would carry text.
        e.preventDefault();
        void bridge.shelfDrag(d.id);
      }}
    >
      <p className="truncate text-[13px] font-medium" title={d.file_name}>
        {d.file_name}
      </p>
      <p className="telemetry mt-0.5 text-ink-faint">
        <span className={d.state === 'failed' ? 'text-danger-ink' : d.state === 'ready' ? 'text-warn' : ''}>{STATE_LABEL[d.state]}</span> •{' '}
        {d.state === 'active' ? `${formatBytes(d.received)}${d.total ? ` / ${formatBytes(d.total)}` : ''}` : formatBytes(d.total || d.received)}
        {d.host ? ` • ${d.host}` : ''}
      </p>
      {d.state === 'active' && (
        <div className="mt-2 flex items-center gap-2">
          <div
            role="progressbar"
            aria-label={tx('{0} indirme ilerlemesi', d.file_name)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
            className="h-1 flex-1 overflow-hidden rounded-full bg-white/10"
          >
            <div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${(percent ?? 100) / 100})`, opacity: percent === null ? 0.35 : 1 }} />
          </div>
          <span className="w-9 text-right font-mono text-[11px] text-ink-dim">{percent === null ? '…' : `%${percent}`}</span>
        </div>
      )}
      <div className="mt-2 flex justify-end gap-1">
        {d.state === 'active' ? (
          <Button variant="quiet" onClick={() => void act(d.id, 'cancel')}>
            {tx('İptal')}
          </Button>
        ) : (
          <Button variant="quiet" onClick={() => void act(d.id, 'remove')}>
            {d.state === 'ready' ? tx('Sil') : tx('Listeden kaldır')}
          </Button>
        )}
        {d.state === 'ready' && (
          <Button variant="primary" onClick={() => void act(d.id, 'save')}>
            {tx('Kaydet')}
          </Button>
        )}
        {d.state === 'saved' && <Button onClick={() => void act(d.id, 'reveal')}>{tx('Klasörde göster')}</Button>}
        {usable && page && (
          <Button variant="quiet" aria-label={tx('{0} dosyasını sayfaya yükle', d.file_name)} onClick={() => void upload()}>
            {tx('Sayfaya yükle')}
          </Button>
        )}
      </div>
    </li>
  );
}

/** Zero-trace downloads: files wait in a session cache until the user keeps them. */
export function DownloadsDrawer() {
  const downloads = useUI((s) => s.downloads);
  return (
    <Drawer title={tx('İndirmeler')} onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {downloads.length === 0 ? (
          <Empty icon={<DownloadIcon width={24} height={24} />} title={tx('Bu oturumda indirme yok')}>
            {tx('İnen dosyalar önce geçici önbellekte bekler.')}
          </Empty>
        ) : (
          <ul className="space-y-2" aria-label={tx('İndirme listesi')}>
            {downloads.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </ul>
        )}
      </div>
      <p className="border-t border-line p-3 text-xs text-ink-dim">
        {tx('Bir dosyayı sitenin yükleme kutusuna sürükleyebilirsiniz. “Kaydet” demediğiniz dosyalar ve bu liste; “Oturumu Temizle” ile, uygulama kapanırken ve açılırken silinir.')}
      </p>
    </Drawer>
  );
}
