// A screenshot in the drawing editor, over the window. The picture stays on this computer.

import { useCallback, useEffect, useRef, useState } from 'react';
import { part } from '../lib/part';
import { docOfPng } from '../features/draw/files';
import { isDirty, start, type History } from '../features/draw/history';
import { Unsaved } from '../features/draw/Unsaved';
import { tx } from '../lib/lang';
import { useUI } from '../store';
import { Button, useDialogFocus } from './ui';

const DrawEditor = part(async () => ({ default: (await import('../features/draw/DrawEditor')).DrawEditor }));
const close = () => useUI.getState().openTool(null);
/** A screenshot that found its place is done with. */
const done = (where: 'file' | 'shelf') => {
  close();
  if (where === 'shelf') useUI.getState().openDownloads();
};

export default function ShotEditor({ image, name, region }: { image: string; name: string; region?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const now = useRef<History | null>(null);
  const [first, setFirst] = useState<History | null>(null);
  const [asking, setAsking] = useState(false);
  const leave = () => {
    if (asking) setAsking(false);
    else if (now.current && isDirty(now.current)) setAsking(true);
    else close();
  };
  useDialogFocus(box, leave);
  const keep = useCallback((h: History) => void (now.current = h), []);

  useEffect(() => {
    let live = true;
    void docOfPng(image).then((doc) => live && setFirst(start(doc)), () => {
      useUI.getState().showToast(tx('Görsel açılamadı.'));
      close();
    });
    return () => {
      live = false;
    };
  }, [image]);

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={tx('Ekran görüntüsünü düzenle')} className="kz-fade fixed inset-0 z-[55] bg-obsidian">
      {first && (
          <DrawEditor start={first} name={name} firstTool={region ? 'crop' : 'select'} onChange={keep} onDone={done}>
            <Button variant="quiet" onClick={leave}>{tx('Kapat')}</Button>
          </DrawEditor>
      )}
      {asking && <Unsaved onStay={() => setAsking(false)} onLeave={close} />}
    </div>
  );
}
