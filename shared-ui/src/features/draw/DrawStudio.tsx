// Studio › Drawing: begin with an empty sheet, a picture or a saved project.

import { useCallback, useState } from 'react';
import { Button } from '../../components/ui';
import { mark, tx } from '../../lib/lang';
import { stem } from '../../lib/files';
import { useUI } from '../../store';
import { DrawEditor } from './DrawEditor';
import { docOf, Refused } from './files';
import * as hist from './history';
import { keepDrawing, keptDrawing, type Kept } from './kept';
import { newDoc } from './model';
import { Unsaved } from './Unsaved';

const SHEETS: [string, number, number][] = [
  [mark('Geniş'), 1280, 720],
  [mark('Kare'), 1080, 1080],
  [mark('A4 dikey'), 1240, 1754],
];
const WHY: Record<Refused['reason'], string> = {
  large: mark('Bu dosya çok büyük. En çok 60 MB ve 100 megapiksel açılır.'),
  picture: mark('Bu görsel açılamadı. PNG, JPEG, WebP veya SVG seçin.'),
  svg: mark('Bu SVG komut ya da dış kaynak içeriyor, bu yüzden açılmadı.'),
  project: mark('Bu dosya bir KUZGUN çizim projesi değil ya da bozuk.'),
};

export default function DrawStudio() {
  const [open, setOpen] = useState<Kept | null>(keptDrawing);
  const [asking, setAsking] = useState(false);
  const name = open?.name ?? '';
  const keep = useCallback((history: hist.History) => keepDrawing({ history, name }), [name]);
  const begin = (next: Kept) => {
    keepDrawing(next);
    setOpen(next);
  };

  if (open) {
    const leave = () => {
      keepDrawing(null);
      setAsking(false);
      setOpen(null);
    };
    return (
      <div className="relative h-[calc(100vh-var(--kz-top,81px)-190px)] min-h-[460px] overflow-hidden rounded-xl border border-line">
        <DrawEditor start={open.history} name={name} onChange={keep}>
          <Button variant="quiet" onClick={() => (hist.isDirty(keptDrawing()!.history) ? setAsking(true) : leave())}>{tx('Kapat')}</Button>
        </DrawEditor>
        {asking && <Unsaved onStay={() => setAsking(false)} onLeave={leave} />}
      </div>
    );
  }
  const file = async (chosen: File) => {
    try {
      begin({ history: hist.start(await docOf(chosen)), name: stem(chosen.name) });
    } catch (e) {
      useUI.getState().showToast(tx(WHY[e instanceof Refused ? e.reason : 'picture']));
    }
  };
  return (
    <div className="space-y-4">
      <label
        className="block cursor-pointer rounded-xl border border-dashed border-line-strong p-8 text-center text-[13px] text-ink-dim hover:bg-wash/5"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const dropped = e.dataTransfer.files[0];
          if (dropped) void file(dropped);
        }}
      >
        {tx('Görsel veya çizim projesi seçin, ya da buraya bırakın')}
        <input
          type="file"
          aria-label={tx('Görsel veya çizim projesi')}
          accept="image/png,image/jpeg,image/webp,image/svg+xml,.kzdraw"
          className="sr-only"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) void file(chosen);
          }}
        />
      </label>
      <div className="kz-tray flex flex-wrap items-center gap-2 rounded-xl p-4">
        <span className="mr-2 text-[13px] font-medium">{tx('Boş sayfa')}</span>
        {SHEETS.map(([label, w, h]) => (
          <Button key={label} onClick={() => begin({ history: hist.start(newDoc(w, h)), name: tx('Çizim') })}>
            {tx(label)} <span className="text-xs text-ink-dim tabular-nums">{`${w}×${h}`}</span>
          </Button>
        ))}
      </div>
      <p className="text-xs text-ink-dim">{tx('Açık bir sayfayı çizmek için Diğer menüsünden ekran görüntüsü alın.')}</p>
    </div>
  );
}
