import { useEffect, useState } from 'react';
import { windowControls } from '../lib/bridge';
import { tx } from '../lib/lang';
import { useUI } from '../store';
import { CloseIcon, MaximizeIcon, MinimizeIcon, MiniIcon, RestoreIcon } from './icons';

/** `oneRow`: beside the tools in one line they stand apart, and the small strip mode waits in a menu. */
export function WindowControls({ light = false, oneRow = false }: { light?: boolean; oneRow?: boolean }) {
  const [maxed, setMaxed] = useState(false);
  const unlocked = useUI((s) => s.phase === 'unlocked' && !s.welcome);

  useEffect(() => {
    let alive = true;
    let off: () => void = () => {};
    let frame: number | undefined;
    let generation = 0;
    const sync = () => {
      frame = undefined;
      const request = ++generation;
      void windowControls.isMaximized().then((m) => {
        if (alive && generation === request) setMaxed(m);
      });
    };
    const resize = () => {
      if (alive) frame ??= requestAnimationFrame(sync);
    };
    sync();
    void windowControls.onResized(resize).then((un) => (alive ? (off = un) : un()));
    return () => {
      alive = false;
      if (frame !== undefined) cancelAnimationFrame(frame);
      off();
    };
  }, []);

  const base = `kz-window-key grid w-11 cursor-pointer place-items-center transition-colors duration-150 focus-visible:-outline-offset-2 ${light ? 'text-stone-600' : 'text-ink-dim'}`;
  const hover = light ? 'hover:bg-black/10 hover:text-stone-900' : 'hover:bg-wash/10 hover:text-ink';
  return (
    <div className={`flex shrink-0 items-stretch ${oneRow ? 'kz-window-keys' : ''}`} role="group" aria-label={tx('Pencere denetimleri')}>
      {!light && !oneRow && unlocked && (
        <button type="button" aria-label={tx('Mini mod (tüm tarayıcı)')} title={tx('Mini mod: tüm tarayıcı köşede küçük bir şerit olur')} onClick={() => useUI.getState().setMini(true)} className={`${base} ${hover}`}>
          <MiniIcon width={15} height={15} />
        </button>
      )}
      <button type="button" aria-label={tx('Küçült')} title={tx('Küçült')} onClick={() => void windowControls.minimize()} className={`${base} ${hover}`}>
        <MinimizeIcon width={15} height={15} />
      </button>
      <button
        type="button"
        aria-label={maxed ? tx('Eski boyuta getir') : tx('Büyüt')}
        title={maxed ? tx('Eski boyuta getir') : tx('Büyüt')}
        onClick={() => void windowControls.toggleMaximize()}
        className={`${base} ${hover}`}
      >
        {maxed ? <RestoreIcon width={15} height={15} /> : <MaximizeIcon width={15} height={15} />}
      </button>
      <button
        type="button"
        aria-label={tx('Pencereyi kapat')}
        title={tx('Pencereyi kapat')}
        onClick={() => void windowControls.close()}
        className={`${base} hover:bg-ghost hover:text-white`}
      >
        <CloseIcon width={15} height={15} />
      </button>
    </div>
  );
}

/**
 * Title strip of the screens without a toolbar (setup, lock, panic screen). The window has no
 * OS frame, so without it there would be nothing to drag it by or close it with.
 */
export function TitleStrip({ light = false }: { light?: boolean }) {
  return (
    <div data-tauri-drag-region className={`flex h-9 shrink-0 items-stretch justify-end ${light ? 'bg-white' : ''}`}>
      <WindowControls light={light} />
    </div>
  );
}
