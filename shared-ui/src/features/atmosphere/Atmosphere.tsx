import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { calm } from '../../lib/theme';
import type { AtmosphereChoice, AtmosphereId } from '../../lib/types';
import { useUI } from '../../store';
import { sparing } from '../../store/model';
import { useScene } from './scene';
import { Show } from './show';
import { loadYard, useYard } from './yard/state';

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
  const saving = useUI(sparing);
  const paused = useScene((s) => s.paused);
  const swept = useScene((s) => s.swept);
  const shaken = useScene((s) => s.shaken);
  // Its code comes with the first thing that is built.
  const building = useScene((s) => s.building);
  const stands = useYard((s) => s.yard.statues.length > 0);
  const built = building || stands;
  const { id, density, speed, wind, pile, melt, grain, quality, touch, play } = choice;
  const still = quiet || saving || paused;
  const now = useRef({ choice, still, dark: side === 'dark' });
  now.current = { choice, still, dark: side === 'dark' };

  // One scene for as long as it is the same one: a dial, a pause or the other side of the theme does not begin it anew.
  useEffect(() => {
    const el = canvas.current;
    if (!el?.parentElement) return;
    const begun = new Show(el, el.parentElement, { ...now.current.choice, id }, { dark: now.current.dark, still: now.current.still });
    show.current = begun;
    return () => {
      begun.end();
      show.current = null;
    };
  }, [id]);
  useEffect(() => show.current?.tune({ id, density, speed, wind, pile, melt, grain, quality, touch, play }), [id, density, speed, wind, pile, melt, grain, quality, touch, play]);
  useEffect(() => show.current?.rest(still), [still]);
  useEffect(() => show.current?.dress(side === 'dark'), [side]);
  const [was] = useState({ swept, shaken });
  useEffect(() => {
    if (swept !== was.swept) show.current?.clear();
  }, [swept, was]);
  useEffect(() => {
    if (shaken !== was.shaken) show.current?.shake();
  }, [shaken, was]);
  useEffect(() => {
    if (id === 'snow') loadYard();
  }, [id]);
  useEffect(() => show.current?.resize(), [building]);
  useEffect(() => {
    if (id !== 'snow' || !built) return;
    let gone = false;
    void import('./yard/layer').then(({ yardLayer }) => {
      const on = show.current;
      if (!gone && on) on.lay(yardLayer(on.world, () => on.refresh()));
    });
    return () => {
      gone = true;
      show.current?.lay(null);
    };
  }, [id, built]);

  return <canvas ref={canvas} aria-hidden="true" data-testid="atmosphere" data-still={still || undefined} className="pointer-events-none absolute inset-0 h-full w-full" />;
}
