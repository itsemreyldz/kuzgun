// How pages are drawn on this computer. Kept beside the vault, not in it (see drawing.rs).
import { useEffect, useState } from 'react';
import { Button, inputClass } from '../../components/ui';
import { bridge } from '../../lib/bridge';
import { tx } from '../../lib/lang';
import type { Drawing, DrawingChoice } from '../../lib/types';
import { useUI } from '../../store';

const CHOICES: [DrawingChoice, () => string][] = [
  ['auto', () => tx('Otomatik')],
  ['optimized', () => tx('Optimize')],
  ['compatible', () => tx('Uyumluluk')],
];

const MEANING: Record<DrawingChoice, () => string> = {
  auto: () => tx('Önerilen. Açılışta ekran okuyucu gibi bir araç çalışıyorsa veya kalem varsa Uyumluluk, yoksa Optimize kullanılır.'),
  optimized: () => tx('Uzun kullanımda daha az bellek harcar. Kısıtlamaları:'),
  compatible: () => tx('Ekran okuyucularla ve kalemle en uyumlu seçenek. Uzun kullanımda Windows’un bellek kullanımı artabilir.'),
};

/** What is lost in visuals, one line each, before it is chosen. */
const LIMITS: (() => string)[] = [
  () => tx('Ekran okuyucu ve sesle denetim, sayfada odaktaki öğeyi bulamayabilir. Böyle bir araç kullanıyorsanız Uyumluluk’u seçin.'),
  () => tx('Kalemle yazı kutusunun içine doğrudan yazmak çalışmayabilir. Kalemi fare gibi kullanmak etkilenmez.'),
  () => tx('Sonradan yardımcı araç açılsa veya kalem bağlansa da kendiliğinden değişmez; Otomatik her açılışta yeniden bakar.'),
];

export function DrawingSetting() {
  const [state, setState] = useState<Drawing | null>(null);
  useEffect(() => {
    const look = () => void bridge.drawingState().then(setState, () => {});
    look();
    // A reader may have been started, or closed, in the meantime.
    const unlisten = bridge.onAppFocus(look);
    return () => void unlisten.then((stop) => stop());
  }, []);
  if (!state) return null;

  const choose = (choice: DrawingChoice) =>
    void bridge.drawingChoose(choice).then(setState, () => useUI.setState({ toast: tx('Ayar kaydedilemedi.') }));

  return (
    <>
      <label className="flex min-h-11 items-center justify-between gap-4 py-1.5 text-[13px] font-medium">
        <span className="min-w-0">
          {tx('Sayfa çizimi')}
          <span className="block text-xs font-normal text-ink-dim">
            {(state.choice === 'auto' || (state.choice === 'optimized') !== state.optimized) && (state.optimized ? tx('Şu an: Optimize') : tx('Şu an: Uyumluluk'))}
            {state.assisted && ` · ${tx('yardımcı araç çalışıyor')}`}
            {state.pen && ` · ${tx('kalem var')}`}
          </span>
        </span>
        <select value={state.choice} onChange={(e) => choose(e.target.value as DrawingChoice)} className={`${inputClass} !w-52 shrink-0`}>
          {CHOICES.map(([value, label]) => (
            <option key={value} value={value}>
              {label()}
            </option>
          ))}
        </select>
      </label>
      <p className="pb-2 text-xs leading-relaxed text-ink-dim">{MEANING[state.choice]()}</p>
      {state.choice === 'optimized' && (
        <ul className="list-disc space-y-1 pb-2 pl-4 text-xs leading-relaxed text-ink-dim">
          {LIMITS.map((limit) => (
            <li key={limit()}>{limit()}</li>
          ))}
        </ul>
      )}
      {state.next !== state.optimized && (
        <div className="flex min-h-11 items-center justify-between gap-3" role="status">
          <span className="text-xs text-warn">{tx('Yeniden başlatınca geçerli olur')}</span>
          <Button onClick={() => void bridge.appRelaunch()}>{tx('Şimdi yeniden başlat')}</Button>
        </div>
      )}
    </>
  );
}
