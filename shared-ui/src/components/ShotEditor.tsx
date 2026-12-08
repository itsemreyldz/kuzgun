// Mark up a screenshot before sharing it: arrows, highlighter and a blur brush
// that destroys the pixels it covers. Everything stays on this computer.

import { tx, mark } from '../lib/lang';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useUI } from '../store';
import { bridge, toCmdError } from '../lib/bridge';
import { errorText } from '../i18n';
import { draw, type Mark, type Pen } from '../lib/marks';
import { Button, useDialogFocus } from './ui';

const PENS: [Pen, string][] = [
  ['arrow', mark('Ok')],
  ['highlight', mark('Vurgula')],
  ['blur', mark('Bulanıklaştır')],
];

const close = () => useUI.getState().openTool(null);
const toast = (text: string) => useUI.setState({ toast: text });

export default function ShotEditor({ image, name }: { image: string; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const base = useRef<HTMLImageElement | null>(null);
  const [pen, setPen] = useState<Pen>('arrow');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [drawing, setDrawing] = useState<Mark | null>(null);
  const [loaded, setLoaded] = useState(false);
  useDialogFocus(box, close);

  useEffect(() => {
    const picture = new Image();
    picture.onload = () => {
      base.current = picture;
      setLoaded(true);
    };
    picture.src = `data:image/png;base64,${image}`;
  }, [image]);

  useEffect(() => {
    if (loaded && canvas.current && base.current) draw(canvas.current, base.current, drawing ? [...marks, drawing] : marks);
  }, [loaded, marks, drawing]);

  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const scale = e.currentTarget.width / (r.width || 1);
    return { x: (e.clientX - r.left) * scale, y: (e.clientY - r.top) * scale };
  };

  const data = () => canvas.current?.toDataURL('image/png') ?? '';

  const save = async () => {
    try {
      if (await bridge.saveImage(name, data().split(',')[1] ?? '')) {
        toast(tx('Ekran görüntüsü kaydedildi.'));
        close();
      }
    } catch (e) {
      const err = toCmdError(e);
      toast(errorText(err.code, err.message));
    }
  };

  const copy = async () => {
    try {
      const blob = await new Promise<Blob | null>((done) => canvas.current?.toBlob(done, 'image/png'));
      if (!blob) throw new Error('empty');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast(tx('Görüntü panoya kopyalandı.'));
    } catch {
      toast(tx('Görüntü panoya kopyalanamadı; kaydedebilirsiniz.'));
    }
  };

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={tx('Ekran görüntüsünü düzenle')} className="kz-fade fixed inset-0 z-[55] flex flex-col bg-black/90 p-4">
      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label={tx('Kalem')} className="flex gap-1">
          {PENS.map(([value, label]) => (
            <Button key={value} role="radio" aria-checked={pen === value} variant={pen === value ? 'primary' : 'quiet'} onClick={() => setPen(value)}>
              {tx(label)}
            </Button>
          ))}
        </div>
        <Button variant="quiet" disabled={!marks.length} onClick={() => setMarks((m) => m.slice(0, -1))}>
          {tx('Geri al')}
        </Button>
        <span className="flex-1" />
        <Button variant="quiet" onClick={() => void copy()}>
          {tx('Panoya kopyala')}
        </Button>
        <Button
          variant="quiet"
          onClick={() =>
            void bridge.shelfAdd(`${name}.png`, data().split(',')[1] ?? '').then(
              () => {
                toast(tx('Görüntü indirme rafında; istediğiniz yükleme kutusuna sürükleyin.'));
                close();
                useUI.getState().setPanel('downloads');
              },
              () => toast(tx('Görüntü rafa konulamadı.')),
            )
          }
        >
          {tx('Rafa koy')}
        </Button>
        <Button onClick={() => void save()} data-autofocus>
          {tx('Kaydet')}
        </Button>
        <Button variant="quiet" onClick={close}>
          {tx('Kapat')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto text-center">
        <canvas
          ref={canvas}
          data-testid="shot-canvas"
          aria-label={tx('Ekran görüntüsü')}
          className="inline-block max-w-full cursor-crosshair touch-none border border-line"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            const p = point(e);
            setDrawing({ pen, x1: p.x, y1: p.y, x2: p.x, y2: p.y });
          }}
          onPointerMove={(e) => {
            if (!drawing) return;
            const p = point(e);
            setDrawing({ ...drawing, x2: p.x, y2: p.y });
          }}
          onPointerUp={(e) => {
            if (!drawing) return;
            const p = point(e);
            setDrawing(null);
            // A click without a drag marks nothing.
            if (Math.hypot(p.x - drawing.x1, p.y - drawing.y1) > 4) setMarks((m) => [...m, { ...drawing, x2: p.x, y2: p.y }]);
          }}
        />
      </div>
    </div>
  );
}
