import { userMedia } from '../lib/bridge';
// A camera view that reads one pairing QR code. The camera runs only while this is on screen:
// every track is stopped when a code is read, when it is closed and when the panel goes away.

import { tx } from '../lib/lang';
import { useEffect, useRef, useState } from 'react';
import { readQr } from '../lib/qrScan';
import { Button } from './ui';

/** Frames are shrunk to this width before decoding: a symbol held in front of a camera is large. */
const DECODE_WIDTH = 640;

type VideoWithFrames = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: () => void) => number;
  cancelVideoFrameCallback?: (id: number) => void;
};

function whyNoCamera(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return tx('Kamera izni verilmedi. Windows Ayarları › Gizlilik › Kamera bölümünde masaüstü uygulamalarına izin verin.');
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return tx('Kamera bulunamadı.');
  return tx('Kamera açılamadı.');
}

export default function ScanQr({ onText, onClose }: { onText: (text: string) => void; onClose: () => void }) {
  const video = useRef<VideoWithFrames>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'opening' | 'scanning' | 'failed'>('opening');
  const [message, setMessage] = useState('');
  // The latest callbacks, so the camera is not reopened when the parent re-renders.
  const give = useRef(onText);
  give.current = onText;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let over = false;
    let pending = 0;
    const view = video.current!;

    const stop = () => {
      over = true;
      if (view.cancelVideoFrameCallback) view.cancelVideoFrameCallback(pending);
      else cancelAnimationFrame(pending);
      stream?.getTracks().forEach((t) => t.stop());
      view.srcObject = null;
    };

    const look = () => {
      if (over) return;
      const w = view.videoWidth;
      const h = view.videoHeight;
      const context = canvas.current?.getContext('2d', { willReadFrequently: true });
      if (w && h && context && canvas.current) {
        const scale = Math.min(1, DECODE_WIDTH / w);
        canvas.current.width = Math.round(w * scale);
        canvas.current.height = Math.round(h * scale);
        context.drawImage(view, 0, 0, canvas.current.width, canvas.current.height);
        const text = readQr(context.getImageData(0, 0, canvas.current.width, canvas.current.height));
        if (text) {
          stop();
          give.current(text);
          return;
        }
      }
      next();
    };
    // One decode per delivered frame; nothing runs between frames.
    const next = () => {
      pending = view.requestVideoFrameCallback ? view.requestVideoFrameCallback(look) : requestAnimationFrame(look);
    };

    userMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
      .then(async (s) => {
        if (over) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        view.srcObject = s;
        await view.play().catch(() => undefined);
        setState('scanning');
        next();
      })
      .catch((e: unknown) => {
        if (over) return;
        setMessage(whyNoCamera(e));
        setState('failed');
      });
    return stop;
  }, []);

  return (
    <div className="space-y-2.5 rounded-md border border-line p-3">
      <div className="relative overflow-hidden rounded-md bg-black" hidden={state === 'failed'}>
        <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" aria-label={tx('Kamera görüntüsü')} />
      </div>
      <canvas ref={canvas} hidden />
      <p role={state === 'failed' ? 'alert' : 'status'} className="text-xs text-ink-dim">
        {state === 'opening' && tx('Kamera açılıyor…')}
        {state === 'scanning' && tx('Diğer cihazdaki QR kodunu kameraya tutun.')}
        {state === 'failed' && message}
      </p>
      <div className="flex justify-end">
        <Button variant="quiet" onClick={onClose}>
          {tx('Kamerayı kapat')}
        </Button>
      </div>
    </div>
  );
}
