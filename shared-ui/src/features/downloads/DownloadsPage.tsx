import { useRef, useState } from 'react';
import { useKept, useReturn } from '../../lib/places';
import { tx } from '../../lib/lang';
import { activeTab, useUI } from '../../store';
import { bridge, toCmdError } from '../../lib/bridge';
import { KIND_LABELS, kindOf, seen, type Kind } from '../../lib/downloadKinds';
import { errorText } from '../../i18n';
import type { DownloadItem, DownloadState } from '../../lib/types';
import { Button, Empty, inputClass } from '../../components/ui';
import { LIMITS, limitName, PauseQuestion } from './AtLock';
import { PageFrame } from '../../components/PageFrame';
import { DownloadIcon } from '../../components/icons';

const STATE_LABEL: Record<DownloadState, string> = {
  get active() {
    return tx('İndiriliyor');
  },
  get paused() {
    return tx('Duraklatıldı');
  },
  get interrupted() {
    return tx('Yarıda kaldı');
  },
  get ready() {
    return tx('Geçici (kapanınca silinir)');
  },
  get saved() {
    return tx('Kaydedildi');
  },
  get failed() {
    return tx('Başarısız');
  },
  get cancelled() {
    return tx('İptal edildi');
  },
};

/** What there is to say about a download that failed; nothing is said that is not known. */
const WHY: Record<NonNullable<DownloadItem['why']>, () => string> = {
  full: () => tx('Disk dolu. Yer açıp yeniden indirin.'),
  disk: () => tx('Dosya yazılamadı: klasör veya sürücü artık orada değil ya da yazmaya kapalı.'),
  changed: () => tx('Sunucudaki dosya bu arada değişti. Eski ve yeni parçalar birleştirilmedi; baştan indirin.'),
  cut: () => tx('Bağlantı koptu ve sunucu kalan kısmı ayrı vermiyor. Baştan indirmeniz gerekir.'),
  server: () => tx('Sunucu dosyayı vermedi.'),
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

const say = (e: unknown) => {
  const err = toCmdError(e);
  useUI.getState().showToast(errorText(err.code, err.message));
};

/** The file's SHA-256 beside the one the publisher gave. */
function Hash({ hash }: { hash: string }) {
  const [expected, setExpected] = useState('');
  const wanted = expected.trim().toLowerCase();
  return (
    <div className="mt-2 space-y-1.5">
      <p className="font-mono text-[11px] break-all text-ink-dim">{hash}</p>
      <input aria-label={tx('Beklenen SHA-256')} placeholder={tx('Beklenen SHA-256')} className={`${inputClass} font-mono !text-[11px]`} value={expected} onChange={(e) => setExpected(e.target.value)} />
      {wanted && (
        <p role="status" className={`text-xs ${wanted === hash ? 'text-accent' : 'text-danger-ink'}`}>
          {wanted === hash ? tx('Eşleşiyor.') : tx('Eşleşmiyor: dosya beklenenden farklı.')}
        </p>
      )}
    </div>
  );
}

/** From this size on, several connections are worth offering. */
const SPLITTABLE = 8 * 1024 * 1024;

function FromAddress() {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const start = async () => {
    if (!url.trim() || busy) return;
    setBusy(true);
    try {
      await bridge.downloadUrl(url.trim());
      setUrl('');
      await useUI.getState().refreshDownloads();
    } catch (e) {
      say(e);
    }
    setBusy(false);
  };
  return (
    <form
      className='flex gap-2 border-t border-line px-2 py-3'
      onSubmit={(e) => {
        e.preventDefault();
        void start();
      }}
    >
      <input aria-label={tx('Bağlantıdan indir')} placeholder={tx('Bağlantıdan indir')} className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} />
      <Button type='submit' disabled={busy || !url.trim()}>
        {tx('İndir')}
      </Button>
    </form>
  );
}

function SpeedLimit() {
  const settings = useUI((s) => s.vault?.data.settings);
  if (!settings) return null;
  return (
    <label className="flex items-center justify-between gap-3 border-t border-line px-2 py-2.5 text-[13px]">
      {tx('İndirme başına hız sınırı')}
      <select
        className={`${inputClass} !w-auto min-w-32`}
        value={settings.download_limit_kbps}
        onChange={(e) => void useUI.getState().saveSettings({ ...settings, download_limit_kbps: Number(e.target.value) })}
      >
        {LIMITS.map((kb) => (
          <option key={kb} value={kb}>
            {limitName(kb)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Row({ d }: { d: DownloadItem }) {
  const [hash, setHash] = useState('');
  const running = d.state === 'active' || d.state === 'paused' || d.state === 'interrupted';
  const act = useUI((s) => s.downloadAction);
  const [asking, setAsking] = useState(false);
  // A server that cannot go on in the middle would make the user begin again: said before, not after.
  const pause = async () => {
    const safe = await bridge.downloadResumable(d.id).catch(() => false);
    if (safe) return act(d.id, 'pause');
    setAsking(true);
  };
  // The page a file can go to: the one in front, or, from this page's own tab, the one it was opened from.
  const page = useUI((s) => {
    const here = activeTab(s);
    const target = here?.view === 'downloads' ? s.tabs.find((t) => t.id === here.from) : here;
    return target?.url?.startsWith('http') ? target.id : null;
  });
  const percent = d.total > 0 ? Math.floor((d.received / d.total) * 100) : null;
  const usable = d.state === 'ready' || d.state === 'saved';
  const upload = async () => {
    try {
      await bridge.shelfUpload(page!, d.id);
      useUI.getState().showToast(tx('{0} sayfanın yükleme kutusuna verildi.', d.file_name));
    } catch (e) {
      say(e);
    }
  };
  return (
    <li
      data-row={d.id}
      className={`rounded-[10px] px-2 py-3 hover:bg-wash/[0.03] ${usable ? 'cursor-grab' : ''}`}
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
      <p className="mt-1 break-words text-xs tabular-nums text-ink-dim">
        <span className={d.state === 'failed' ? 'text-danger-ink' : d.state === 'ready' ? 'text-warn' : ''}>{STATE_LABEL[d.state]}</span> •{' '}
        {running ? `${formatBytes(d.received)}${d.total ? ` / ${formatBytes(d.total)}` : ''}` : formatBytes(d.total || d.received)}
        {d.host ? ` • ${d.host}` : ''}
        {(d.parts ?? 0) > 1 ? ` • ${tx('{0} bağlantı', d.parts)}` : ''}
      </p>
      {d.state === 'failed' && d.why && <p className="mt-1 text-xs text-ink-dim">{WHY[d.why]()}</p>}
      {running && (
        <div className="mt-2 flex items-center gap-2">
          <div
            role="progressbar"
            aria-label={tx('{0} indirme ilerlemesi', d.file_name)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
            className="h-1 flex-1 overflow-hidden rounded-full bg-wash/10"
          >
            <div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${(percent ?? 100) / 100})`, opacity: percent === null ? 0.35 : 1 }} />
          </div>
          <span className="w-9 text-right font-mono text-[11px] text-ink-dim">{percent === null ? '…' : `%${percent}`}</span>
        </div>
      )}
      {asking && d.state === 'active' && (
        <PauseQuestion
          received={formatBytes(d.received)}
          onKeep={() => setAsking(false)}
          onPause={() => {
            setAsking(false);
            void act(d.id, 'pause');
          }}
        />
      )}
      {hash && <Hash hash={hash} />}
      <div className="mt-2 flex flex-wrap justify-end gap-1">
        {running ? (
          <Button variant="quiet" onClick={() => void act(d.id, 'cancel')}>
            {tx('İptal')}
          </Button>
        ) : (
          <Button variant="quiet" onClick={() => void act(d.id, 'remove')}>
            {d.state === 'ready' ? tx('Sil') : tx('Listeden kaldır')}
          </Button>
        )}
        {d.state === 'active' && d.pane && !d.parts && d.total >= SPLITTABLE && (
          <Button variant='quiet' onClick={() => void bridge.downloadSplit(d.id).then(() => useUI.getState().refreshDownloads(), say)}>
            {tx('Parçalı indir')}
          </Button>
        )}
        {d.state === 'active' && (
          <Button aria-label={tx('{0} indirmesini duraklat', d.file_name)} onClick={() => void pause()}>
            {tx('Duraklat')}
          </Button>
        )}
        {(d.state === 'interrupted' || d.state === 'paused') && (
          <Button variant="primary" onClick={() => void act(d.id, 'resume')}>
            {tx('Sürdür')}
          </Button>
        )}
        {usable && !hash && (
          <Button variant="quiet" onClick={() => void bridge.downloadHash(d.id).then(setHash, say)}>
            SHA-256
          </Button>
        )}
        {d.state === 'ready' && (
          <Button variant="primary" onClick={() => void act(d.id, 'save')}>
            {tx('Kaydet')}
          </Button>
        )}
        {d.state === 'saved' && <Button variant={seen(d.file_name) ? 'quiet' : undefined} onClick={() => void act(d.id, 'reveal')}>{tx('Klasörde göster')}</Button>}
        {d.state === 'saved' && seen(d.file_name) && (
          <Button aria-label={tx('{0} dosyasını aç', d.file_name)} onClick={() => void act(d.id, 'open')}>
            {tx('Aç')}
          </Button>
        )}
        {usable && page && (
          <Button variant="quiet" aria-label={tx('{0} dosyasını sayfaya yükle', d.file_name)} onClick={() => void upload()}>
            {tx('Sayfaya yükle')}
          </Button>
        )}
      </div>
    </li>
  );
}

/** `kuzgun://downloads`: zero-trace downloads; files wait in a session cache until the user keeps them. */
export default function DownloadsPage() {
  const downloads = useUI((s) => s.downloads);
  const [only, setOnly] = useKept<Kind | null>('downloads', 'only', null);
  const list = useRef<HTMLDivElement>(null);
  useReturn('downloads', list);
  const kinds = [...new Set(downloads.map((d) => kindOf(d.file_name)))];
  // A filter whose files are all gone would leave an empty list behind.
  const chosen = only && kinds.includes(only) ? only : null;
  const waiting = downloads.filter((d) => d.state === 'ready');
  const [keeping, setKeeping] = useState(false);
  const keepAll = async () => {
    setKeeping(true);
    let kept = 0;
    try {
      for (const d of waiting) {
        await bridge.downloadSave(d.id);
        kept += 1;
      }
      useUI.getState().showToast(tx('{0} dosya kaydedildi.', kept));
    } catch (e) {
      say(e);
    }
    setKeeping(false);
    await useUI.getState().refreshDownloads();
  };
  const shown = chosen ? downloads.filter((d) => kindOf(d.file_name) === chosen) : downloads;
  return (
    <PageFrame title={tx('İndirmeler')} testId="downloads-page">
      {kinds.length > 1 && (
        <div role="group" aria-label={tx('Dosya türü')} className="flex flex-wrap gap-1 border-b border-line px-2 pb-3">
          {[null, ...kinds].map((kind) => (
            <button
              key={kind ?? 'all'}
              type="button"
              aria-pressed={chosen === kind}
              onClick={() => setOnly(kind)}
              className={`h-7 cursor-pointer rounded-full px-3 text-xs font-medium transition-colors duration-150 ${chosen === kind ? 'bg-wash/[0.12] text-ink' : 'text-ink-dim hover:bg-wash/[0.06] hover:text-ink'}`}
            >
              {kind ? tx(KIND_LABELS[kind]) : tx('Tümü')}
            </button>
          ))}
        </div>
      )}
      {waiting.length > 1 && (
        <div className="flex items-center justify-between gap-3 border-b border-line px-2 py-2.5">
          <p className="text-[13px]">{tx('{0} dosya geçici: kaydedilmezse kapanışta silinir.', waiting.length)}</p>
          <Button variant="primary" disabled={keeping} aria-busy={keeping} onClick={() => void keepAll()}>
            {tx('Hepsini kaydet')}
          </Button>
        </div>
      )}
      <div ref={list} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">
        {downloads.length === 0 ? (
          <Empty icon={<DownloadIcon width={24} height={24} />} title={tx('Bu oturumda indirme yok')}>
            {tx('İnen dosyalar önce geçici önbellekte bekler.')}
          </Empty>
        ) : (
          <ul className="divide-y divide-line" aria-label={tx('İndirme listesi')}>
            {shown.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </ul>
        )}
      </div>
      <FromAddress />
      <SpeedLimit />
      <p className="border-t border-line px-2 py-3 text-xs text-ink-faint">
        {tx('Dosyayı yükleme kutusuna sürükleyebilirsiniz. Kaydetmedikleriniz ve bu liste, temizlikte ve kapanışta silinir.')}
      </p>
    </PageFrame>
  );
}
