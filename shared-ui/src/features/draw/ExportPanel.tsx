// What the exported file will look like, before it is written.

import { useEffect, useState } from 'react';
import { Button, Modal } from '../../components/ui';
import { sizeText } from '../../lib/files';
import { mark, tx } from '../../lib/lang';
import { projectText } from './files';
import { svgOf, type Format } from './exporting';
import { isRedacted, MAX_PIXELS, MAX_SIDE, type Doc } from './model';
import { flat, type Drawable } from './render';

const FORMATS: [Format, string, string][] = [
  ['png', 'PNG', mark('Kayıpsız görsel')],
  ['webp', 'WebP', mark('Daha küçük görsel')],
  ['svg', 'SVG', mark('Büyütülebilen çizim')],
  ['pdf', 'PDF', mark('Tek sayfalık belge')],
  ['project', mark('Proje'), mark('Sonra düzenlemeye devam etmek için')],
];

export function ExportPanel({ doc, picture, onSave, onClose }: { doc: Doc; picture: Drawable | null; onSave: (format: Format, scale: number) => void; onClose: () => void }) {
  const [format, setFormat] = useState<Format>('png');
  const [scale, setScale] = useState(1);
  const [view, setView] = useState<{ src: string; bytes: number } | null>(null);
  const sized = format === 'png' || format === 'webp';
  const k = sized ? scale : 1;
  const hidden = isRedacted(doc);

  useEffect(() => {
    let live = true;
    setView(null);
    const job = async () => {
      const type = format === 'webp' ? 'image/webp' : format === 'pdf' ? 'image/jpeg' : 'image/png';
      if (format === 'svg') {
        const blob = new Blob([svgOf(doc, picture)], { type: 'image/svg+xml' });
        return { src: URL.createObjectURL(blob), bytes: blob.size };
      }
      const blob = await new Promise<Blob | null>((done) => flat(doc, picture, type, k).toBlob(done, type, 0.92));
      if (!blob) return null;
      return { src: URL.createObjectURL(blob), bytes: format === 'project' ? new Blob([projectText(doc)]).size : blob.size };
    };
    let made: string | undefined;
    void job().then((v) => {
      made = v?.src;
      if (live) setView(v);
      else if (made) URL.revokeObjectURL(made);
    }, () => {});
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [doc, picture, format, k]);

  return (
    <Modal title={tx('Dışa aktar')} onClose={onClose} className="max-w-2xl">
      <div className="mt-4 grid gap-4 sm:grid-cols-[220px_1fr]">
        <div>
          <div role="radiogroup" aria-label={tx('Biçim')} className="space-y-1">
            {FORMATS.map(([id, name, about]) => (
              <button key={id} type="button" role="radio" aria-checked={format === id} onClick={() => setFormat(id)} className={`block w-full cursor-pointer rounded-lg border px-3 py-1.5 text-left ${format === id ? 'border-accent bg-accent/10' : 'border-transparent hover:bg-wash/5'}`}>
                <span className="block text-[13px] font-medium">{tx(name)}</span>
                <span className="block text-xs text-ink-dim">{tx(about)}</span>
              </button>
            ))}
          </div>
          {sized && (
            <div role="radiogroup" aria-label={tx('Boyut')} className="kz-segments mt-3">
              {[0.5, 1, 2].map((v) => (
                <button key={v} type="button" role="radio" aria-checked={scale === v} aria-selected={scale === v} disabled={Math.max(doc.w, doc.h) * v > MAX_SIDE || doc.w * doc.h * v * v > MAX_PIXELS} onClick={() => setScale(v)} className="kz-segment disabled:opacity-40">{`${v}×`}</button>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0">
          <div className="kz-paper flex h-64 items-center justify-center overflow-hidden rounded-lg border border-line">
            {view && <img src={view.src} alt={tx('Dışa aktarma önizlemesi')} className="max-h-full max-w-full object-contain" />}
          </div>
          <p className="mt-2 text-xs text-ink-dim tabular-nums" role="status">
            {`${Math.round(doc.w * k)} × ${Math.round(doc.h * k)}`}
            {view && ` · ${sizeText(view.bytes)}`}
          </p>
          {hidden && format === 'svg' && <p className="mt-2 text-xs text-warn">{tx('Karartma olduğu için SVG tek düz görsel olarak kaydedilir; şekiller ayrılmaz.')}</p>}
          {format === 'project' && (doc.base || hidden) && <p className="mt-2 text-xs text-warn">{tx('Proje dosyası asıl görseli ve karartmaların altını içerir. Paylaşmak için başka biçim seçin.')}</p>}
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="quiet" onClick={onClose}>{tx('Vazgeç')}</Button>
        <Button variant="primary" data-autofocus onClick={() => onSave(format, k)}>{tx('Kaydet')}</Button>
      </div>
    </Modal>
  );
}
