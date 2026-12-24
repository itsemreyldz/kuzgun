// Asked before a drawing with unsaved steps is closed.

import { Button } from '../../components/ui';
import { tx } from '../../lib/lang';

export function Unsaved({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 p-4">
      <div role="alertdialog" aria-label={tx('Çizim kaydedilmedi')} className="glass kz-pop max-w-sm rounded-xl p-5">
        <h2 className="text-base font-semibold">{tx('Çizim kaydedilmedi')}</h2>
        <p className="mt-1 text-[13px] text-ink-dim">{tx('Kapatırsanız son değişiklikler kaybolur.')}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="danger" onClick={onLeave}>{tx('Kaydetmeden kapat')}</Button>
          <Button variant="primary" autoFocus onClick={onStay}>{tx('Çizime dön')}</Button>
        </div>
      </div>
    </div>
  );
}
