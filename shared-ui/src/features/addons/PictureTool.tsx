// A picture of the page to point at: take a colour, or measure between two points.

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { tx } from '../../lib/lang';
import { Button, Modal } from '../../components/ui';
import { useUI } from '../../store';
import { complain } from './AddonsDrawer';
import { measure, toHex, toHsl, type Point } from './designMath';

type Colour = [number, number, number];

export default function PictureTool({ png, pageWidth, onClose }: { png: string; pageWidth: number; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<'colour' | 'ruler'>('colour');
  const [colour, setColour] = useState<Colour | null>(null);
  const [points, setPoints] = useState<Point[]>([]);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  const pixels = useRef<Uint8ClampedArray | null>(null);

  useEffect(() => {
    let current = true;
    // The picture carries the monitor’s colour profile. Decoding it straight to sRGB
    // bytes gives the page’s own colours; a canvas would round them its own way.
    const decode = async () => {
      const data = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const { image } = await new ImageDecoder({ data, type: 'image/png' }).decode();
      const [w, h] = [image.codedWidth, image.codedHeight];
      const buffer = new Uint8ClampedArray(w * h * 4);
      await image.copyTo(buffer, { format: 'RGBA', colorSpace: 'srgb' });
      image.close();
      const box = canvas.current;
      if (!current || !box) return;
      box.width = w;
      box.height = h;
      box.getContext('2d')?.putImageData(new ImageData(buffer, w, h), 0, 0);
      pixels.current = buffer;
      setSize({ w, h });
    };
    void decode().catch(complain);
    return () => {
      current = false;
    };
  }, [png]);

  const pick = (e: MouseEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget;
    const bounds = box.getBoundingClientRect();
    const at = { x: Math.floor(((e.clientX - bounds.left) * box.width) / bounds.width), y: Math.floor(((e.clientY - bounds.top) * box.height) / bounds.height) };
    if (mode === 'ruler') return setPoints((old) => (old.length === 1 ? [old[0]!, at] : [at]));
    const from = (at.y * box.width + at.x) * 4;
    const data = pixels.current?.subarray(from, from + 3);
    if (data?.length === 3) setColour([data[0]!, data[1]!, data[2]!]);
  };

  const scale = size && pageWidth > 0 ? size.w / pageWidth : 1;
  const [from, to] = points;
  const found = from && to ? measure(from, to, scale) : null;
  const copy = (text: string) => void useUI.getState().copyText(text, tx('Panoya kopyalandı.'));

  return (
    <Modal title={tx('Görüntüde ölç ve renk al')} onClose={onClose} className="max-w-4xl">
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button aria-pressed={mode === 'colour'} variant={mode === 'colour' ? 'primary' : 'secondary'} onClick={() => setMode('colour')}>
          {tx('Renk al')}
        </Button>
        <Button aria-pressed={mode === 'ruler'} variant={mode === 'ruler' ? 'primary' : 'secondary'} onClick={() => setMode('ruler')}>
          {tx('Cetvel')}
        </Button>
        <div role="status" className="flex items-center gap-2 font-mono text-xs">
          {mode === 'colour' && colour && (
            <>
              <span aria-hidden className="h-5 w-5 rounded border border-line" style={{ background: toHex(...colour) }} />
              <Button variant="quiet" onClick={() => copy(toHex(...colour))}>
                {toHex(...colour)}
              </Button>
              <span>
                rgb({colour.join(', ')}) · {toHsl(...colour)}
              </span>
            </>
          )}
          {mode === 'ruler' && (found ? <span>{tx('{0} px (en {1}, boy {2})', found.length, found.width, found.height)}</span> : <span>{tx('İki nokta seçin.')}</span>)}
        </div>
      </div>
      <div className="mt-3 max-h-[60vh] overflow-auto rounded-md border border-line">
        <canvas ref={canvas} onClick={pick} data-testid="page-picture" aria-label={tx('Sayfanın görüntüsü')} className="block w-full cursor-crosshair" />
      </div>
    </Modal>
  );
}
