// The offline file station: join and split PDFs, convert pictures, convert
// sound and video. Nothing is uploaded anywhere.

import { useEffect, useState, type DragEvent } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import { convertImage, sizeText, stem, toBase64 } from '../lib/files';
import { Button, Drawer, Field, inputClass } from './ui';

const heading = 'telemetry mb-1 mt-4 text-ink-dim';

const toast = (text: string) => useUI.setState({ toast: text });
const report = (e: unknown) => {
  const err = toCmdError(e);
  toast(errorText(err.code, err.message));
};

/** A box that takes files by dropping them or through the file window. */
function Files({ label, accept, onFiles }: { label: string; accept: string; onFiles: (files: File[]) => void }) {
  const drop = (e: DragEvent) => {
    e.preventDefault();
    onFiles([...e.dataTransfer.files]);
  };
  return (
    <label
      onDragOver={(e) => e.preventDefault()}
      onDrop={drop}
      className="block cursor-pointer rounded-md border border-dashed border-line-strong p-3 text-center text-xs text-ink-dim hover:bg-white/5"
    >
      {label}
      <input
        type="file"
        aria-label={label}
        accept={accept}
        multiple
        className="sr-only"
        onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </label>
  );
}

function Pdf() {
  const [files, setFiles] = useState<File[]>([]);
  const [pages, setPages] = useState(0);
  const [ranges, setRanges] = useState('');
  const [busy, setBusy] = useState(false);
  const single = files.length === 1 ? files[0]! : null;

  useEffect(() => {
    setPages(0);
    if (single) void toBase64(single).then(bridge.pdfPages).then(setPages, report);
  }, [single]);

  const run = async (job: () => Promise<string | null>, done: string) => {
    setBusy(true);
    try {
      if (await job()) toast(done);
    } catch (e) {
      report(e);
    }
    setBusy(false);
  };

  const move = (i: number, by: number) =>
    setFiles((list) => {
      const next = [...list];
      const [item] = next.splice(i, 1);
      next.splice(i + by, 0, item!);
      return next;
    });

  return (
    <section aria-label="PDF">
      <h3 className={heading}>PDF BİRLEŞTİR VE AYIR</h3>
      <Files label="PDF dosyalarını bırakın veya seçin" accept=".pdf,application/pdf" onFiles={(f) => setFiles((old) => [...old, ...f])} />
      <ol className="mt-2 space-y-1">
        {files.map((f, i) => (
          <li key={`${f.name}-${i}`} className="flex items-center gap-1 text-[13px]">
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            <Button variant="quiet" aria-label={`${f.name}: yukarı taşı`} disabled={i === 0} onClick={() => move(i, -1)}>
              ↑
            </Button>
            <Button variant="quiet" aria-label={`${f.name}: aşağı taşı`} disabled={i === files.length - 1} onClick={() => move(i, 1)}>
              ↓
            </Button>
            <Button variant="quiet" aria-label={`${f.name}: listeden çıkar`} onClick={() => setFiles((l) => l.filter((_, n) => n !== i))}>
              Çıkar
            </Button>
          </li>
        ))}
      </ol>
      {files.length > 1 && (
        <Button
          className="mt-2"
          disabled={busy}
          onClick={() => void run(async () => bridge.pdfMerge(await Promise.all(files.map(toBase64))), 'Birleştirilen PDF kaydedildi.')}
        >
          Birleştir ve kaydet
        </Button>
      )}
      {single && pages > 0 && (
        <div className="mt-2 flex items-end gap-2">
          <Field
            className="flex-1"
            label="Alınacak sayfalar"
            hint={`Belgede ${pages} sayfa var. Örnek: 1-3, 5`}
            value={ranges}
            onChange={(e) => setRanges(e.target.value)}
          />
          <Button
            className="mb-5"
            disabled={busy || !ranges.trim()}
            onClick={() => void run(async () => bridge.pdfExtract(await toBase64(single), ranges, stem(single.name)), 'Seçilen sayfalar kaydedildi.')}
          >
            Ayır
          </Button>
        </div>
      )}
    </section>
  );
}

const IMAGE_TYPES = [
  ['image/webp', 'WEBP'],
  ['image/jpeg', 'JPG'],
  ['image/png', 'PNG'],
] as const;

function Pictures() {
  const [type, setType] = useState('image/webp');
  const [quality, setQuality] = useState(80);
  const [max, setMax] = useState(0);
  const [results, setResults] = useState<string[]>([]);

  const convert = async (files: File[]) => {
    setResults([]);
    for (const file of files) {
      try {
        const made = await convertImage(file, type, quality / 100, max);
        if (!(await bridge.saveImage(stem(file.name), made.data))) return;
        setResults((r) => [...r, `${file.name}: ${sizeText(file.size)} → ${sizeText(made.bytes)}`]);
      } catch (e) {
        report(e);
        return;
      }
    }
  };

  return (
    <section aria-label="Görsel dönüştürücü">
      <h3 className={heading}>GÖRSEL DÖNÜŞTÜR VE KÜÇÜLT</h3>
      <div className="flex gap-2">
        <label className="flex-1 text-xs text-ink-dim">
          Biçim
          <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
            {IMAGE_TYPES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1 text-xs text-ink-dim">
          Kalite
          <select className={inputClass} value={quality} disabled={type === 'image/png'} onChange={(e) => setQuality(Number(e.target.value))}>
            <option value={92}>Yüksek</option>
            <option value={80}>Dengeli</option>
            <option value={60}>Küçük dosya</option>
          </select>
        </label>
        <label className="flex-1 text-xs text-ink-dim">
          En uzun kenar
          <select className={inputClass} value={max} onChange={(e) => setMax(Number(e.target.value))}>
            <option value={0}>Aynı kalsın</option>
            <option value={2560}>2560</option>
            <option value={1600}>1600</option>
            <option value={800}>800</option>
          </select>
        </label>
      </div>
      <div className="mt-2">
        <Files label="Görselleri bırakın veya seçin" accept="image/*" onFiles={(f) => void convert(f)} />
      </div>
      <ul className="mt-1 text-xs text-ink-dim" aria-live="polite">
        {results.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </section>
  );
}

function Media() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [format, setFormat] = useState('mp3');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void bridge.ffmpegReady().then((ok) => setReady(!!ok), () => setReady(false));
  }, []);

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      report(e);
    }
    setBusy(false);
  };

  return (
    <section aria-label="Ses ve video dönüştürücü">
      <h3 className={heading}>SES VE VİDEO DÖNÜŞTÜR</h3>
      {ready === false && (
        <p className="mb-2 text-xs text-ink-dim">
          Bu iş için bilgisayarınızda ffmpeg gerekir (ücretsiz). Kurduysanız dosyasını gösterin.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {ready === false && (
          <Button variant="quiet" disabled={busy} onClick={() => void run(async () => setReady(await bridge.ffmpegPick()))}>
            ffmpeg’i seç
          </Button>
        )}
        <label className="flex items-center gap-2 text-xs text-ink-dim">
          Yeni biçim
          <select className={`${inputClass} !w-28`} value={format} onChange={(e) => setFormat(e.target.value)}>
            {['mp3', 'flac', 'wav', 'm4a', 'ogg', 'mp4', 'webm'].map((f) => (
              <option key={f} value={f}>
                {f.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={!ready || busy}
          onClick={() => void run(async () => void ((await bridge.convertMedia(format)) && toast('Dönüştürülen dosya kaydedildi.')))}
        >
          {busy ? 'Dönüştürülüyor…' : 'Dosya seç ve dönüştür'}
        </Button>
      </div>
    </section>
  );
}

export default function StationDrawer() {
  return (
    <Drawer title="Dosya istasyonu" onClose={() => useUI.getState().setPanel(null)}>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <p className="text-xs text-ink-dim">Her şey bu bilgisayarda yapılır; dosyalar hiçbir yere yüklenmez.</p>
        <Pdf />
        <Pictures />
        <Media />
      </div>
    </Drawer>
  );
}
