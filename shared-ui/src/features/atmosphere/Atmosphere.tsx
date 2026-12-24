import { useEffect, useRef, useSyncExternalStore } from 'react';
import { calm } from '../../lib/theme';
import type { AtmosphereChoice, AtmosphereId } from '../../lib/types';
import { useUI } from '../../store';
import { useScene } from './scene';
import { Show } from './show';

/** Tells when the user, a game or the system asks for stillness. */
function watchCalm(changed: () => void): () => void {
  const seen = new MutationObserver(changed);
  seen.observe(document.documentElement, { attributeFilter: ['data-effects', 'data-motion'] });
  const system = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  system?.addEventListener?.('change', changed);
  return () => {
    seen.disconnect();
    system?.removeEventListener?.('change', changed);
  };
}

/** The environment behind one new tab page: a picture that takes no clicks and is not read out. */
export default function Atmosphere({ choice, side }: { choice: AtmosphereChoice & { id: AtmosphereId }; side: 'light' | 'dark' }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const show = useRef<Show | null>(null);
  const quiet = useSyncExternalStore(watchCalm, () => calm());
  const saving = useUI((s) => s.onBattery && !!s.vault?.data.settings.battery_saver);
  const paused = useScene((s) => s.paused);
  const swept = useScene((s) => s.swept);
  const { id, density, speed, wind, touch, play } = choice;
  const still = quiet || saving || paused;

  useEffect(() => {
    const el = canvas.current;
    if (!el?.parentElement) return;
    const now = new Show(el, el.parentElement, { id, density, speed, wind, touch, play }, { dark: side === 'dark', still });
    show.current = now;
    return () => {
      now.end();
      show.current = null;
    };
  }, [id, density, speed, wind, touch, play, side, still]);
  useEffect(() => {
    if (swept) show.current?.clear();
  }, [swept]);

  return <canvas ref={canvas} aria-hidden="true" data-testid="atmosphere" data-still={still || undefined} className="pointer-events-none absolute inset-0 h-full w-full" />;
}
