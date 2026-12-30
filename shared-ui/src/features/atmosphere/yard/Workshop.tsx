import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button, Switch, useDialogFocus } from '../../../components/ui';
import { mark, tx } from '../../../lib/lang';
import { useUI } from '../../../store';
import { useScene } from '../scene';
import { SCARF } from './draw';
import { downAt, draw, easyStep, EXTRAS, FIELD, fieldAt, handful, place, placeNearest, remove, risers, roll, scaleAt, SCARVES, seat, smooth, toggle, wear, wipe, type Extra, type Scarf, type Yard } from './model';
import { loadYard, saveYard, useYard, type Tool } from './state';

const TOOLS: { id: Tool; name: string }[] = [
  { id: 'roll', name: mark('Topu yuvarla') },
  { id: 'thin', name: mark('İnce fırça') },
  { id: 'wide', name: mark('Kalın fırça') },
  { id: 'wipe', name: mark('Silgi') },
  { id: 'throw', name: mark('Kartopu') },
];
const EXTRA: Record<Extra, string> = { nose: mark('Havuç burun'), eyes: mark('Kömür gözler'), buttons: mark('Düğmeler'), arms: mark('Dal kollar'), hat: mark('Bere'), scarf: mark('Atkı'), glasses: mark('Gözlük'), feather: mark('Koyu tüy'), raven: mark('Minik kuzgun') };
const COLOUR: Record<Scarf, string> = { porcelain: mark('Porselen'), iris: mark('İris'), lilac: mark('Leylak'), dawn: mark('Şafak'), shore: mark('Kıyı') };
const STEP = 0.03;

/** The ball or statue under a place of the page, the nearest one first. */
function under(yard: Yard, x: number, down: number, aspect: number): { id: number; statue: boolean } | null {
  const hits = [...yard.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, balls: [b.r], statue: false })), ...yard.statues.map((s) => ({ ...s, statue: true }))].filter((o) => {
    const s = scaleAt(o.y);
    return risers(o.balls).some((up, i) => Math.hypot((o.x - x) * aspect, downAt(o.y) - up * s - down) < Math.max(0.03, o.balls[i]! * s));
  });
  return hits.sort((a, b) => b.y - a.y)[0] ?? null;
}

/** Building in the snow: the page steps aside, and comes back with Escape. */
export default function Workshop() {
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const { yard, tool, chosen } = useYard();
  const back = useYard((s) => s.back.length > 0);
  const ahead = useYard((s) => s.ahead.length > 0);
  const guest = useUI((s) => !!s.info?.guest);
  const [keep, setKeep] = useState(() => !!useUI.getState().vault?.data.settings.snow_yard);
  const [said, setSaid] = useState('');
  const held = useRef<{ id: number | null; x: number; y: number; begun: boolean } | null>(null);
  const kept = useRef(keep);
  kept.current = keep;

  const close = () => useScene.getState().build(false);
  useDialogFocus(box, close, false);
  useEffect(() => {
    loadYard();
    return () => {
      useYard.getState().set({ hand: null, tool: 'roll', chosen: null });
      // Closed because the vault was: nothing is written.
      if (useUI.getState().phase === 'unlocked' && !useUI.getState().ghost && !useUI.getState().info?.guest) saveYard(kept.current);
    };
  }, []);

  const { change, set } = useYard.getState();
  const all = [...yard.statues.map((s) => ({ id: s.id, name: tx('Kardan adam, {0} top', s.balls.length) })), ...yard.balls.map((b) => ({ id: b.id, name: tx('Kar topu') }))];
  const statue = yard.statues.find((s) => s.id === chosen);
  const ball = yard.balls.find((b) => b.id === chosen);
  const full = yard.statues.length >= 3 && yard.statues.every((s) => s.balls.length === 3);

  const at = (e: PointerEvent) => {
    const page = area.current!.parentElement!.getBoundingClientRect();
    const [x, down] = [(e.clientX - page.left) / page.width, (e.clientY - page.top) / page.height];
    return { x, down, y: fieldAt(down), aspect: page.width / page.height };
  };
  const aspect = () => {
    const page = area.current!.parentElement!;
    return Math.max(1, page.clientWidth) / Math.max(1, page.clientHeight);
  };

  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const p = at(e);
    if (tool === 'throw') return set({ thrown: { x: p.x, down: p.down, nth: (useYard.getState().thrown?.nth ?? 0) + 1 } });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    let id: number | null = null;
    if (tool === 'roll') {
      const hit = under(yard, p.x, p.down, p.aspect);
      set({ chosen: hit?.id ?? null });
      if (hit?.statue) return set({ touched: { id: hit.id, nth: (useYard.getState().touched?.nth ?? 0) + 1 } });
      if (hit) id = hit.id;
      else {
        // Snow taken up where the hand went down.
        const more = handful(yard, p.x);
        if (more === yard) return setSaid(tx('En çok dört serbest top olabilir'));
        id = yard.next;
        change({ ...more, balls: more.balls.map((b) => (b.id === id ? { ...b, x: p.x, y: p.y } : b)) });
        set({ chosen: id });
      }
    }
    held.current = { id, x: p.x, y: p.y, begun: false };
  };
  const drag = (e: PointerEvent) => {
    const h = held.current;
    if (!h) return;
    const p = at(e);
    const now = useYard.getState().yard;
    let next = now;
    if (tool === 'wipe') next = wipe(now, p.x, p.y, p.aspect);
    else if (tool === 'thin' || tool === 'wide') next = draw(now, tool, h, p);
    else if (h.id !== null) {
      const over = seat(now, h.id, p.x, p.down, p.aspect);
      set({ hand: over ? { id: h.id, x: p.x, down: p.down } : null });
      if (!over) next = roll(now, h.id, p.x, p.y, p.aspect);
    }
    if (next !== now) {
      // One movement of the hand is one step to take back.
      change(next, !h.begun);
      h.begun = true;
    }
    Object.assign(h, { x: p.x, y: p.y });
  };
  const release = (e: PointerEvent) => {
    const h = held.current;
    held.current = null;
    const hand = useYard.getState().hand;
    if (!h || !hand) return;
    set({ hand: null });
    const p = at(e);
    const now = useYard.getState().yard;
    const on = seat(now, hand.id, p.x, p.down, p.aspect);
    if (!on) return;
    change(place(now, hand.id, on), !h.begun);
    if (on.heavy) setSaid(tx('Bu top alttakinden ağır; yana yuvarlandı'));
    else set({ chosen: on.on });
  };
  const cancel = () => {
    held.current = null;
    set({ hand: null });
  };
  const onKey = (e: KeyboardEvent) => {
    const way = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP * 2], ArrowDown: [0, STEP * 2] }[e.key];
    if (way && ball) {
      e.preventDefault();
      change(roll(yard, ball.id, ball.x + way[0]!, ball.y + way[1]!, aspect()), !e.repeat);
    } else if (e.key === 'Enter' && ball) {
      e.preventDefault();
      put();
    }
  };
  const put = () => {
    if (!ball) return;
    const next = placeNearest(yard, ball.id);
    if (next === yard) return setSaid(tx('Bu topu taşıyacak daha büyük bir top yok'));
    const on = next.statues.find((s) => s.balls.length > (yard.statues.find((o) => o.id === s.id)?.balls.length ?? 1));
    change(next);
    set({ chosen: on?.id ?? null });
    setSaid(tx('Yerleştirildi'));
  };
  const easy = () => {
    const next = easyStep(yard);
    change(next);
    const grown = next.statues.find((s) => s.balls.length !== yard.statues.find((o) => o.id === s.id)?.balls.length);
    set({ chosen: grown?.id ?? next.balls.at(-1)?.id ?? null });
  };
  const chip = 'kz-chip cursor-pointer rounded-lg px-2.5 py-1.5 text-xs';

  return (
    <div ref={box} role="dialog" aria-label={tx('Kar Atölyesi')} data-testid="snow-workshop" className="kz-pop absolute inset-0 z-20">
      <div className="glass absolute top-3 left-1/2 max-h-[calc(50%-20px)] w-[720px] max-w-[calc(100%-24px)] -translate-x-1/2 overflow-y-auto rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="radiogroup" aria-label={tx('Araç')} className="flex flex-wrap gap-1.5">
            {TOOLS.map((t) => (
              <label key={t.id} className={chip}>
                <input type="radio" name="snow-tool" className="sr-only" checked={tool === t.id} onChange={() => set({ tool: t.id })} />
                {tx(t.name)}
              </label>
            ))}
          </div>
          <span className="flex-1" />
          <Button variant="quiet" disabled={!back} onClick={() => useYard.getState().undo()}>
            {tx('Geri al')}
          </Button>
          <Button variant="quiet" disabled={!ahead} onClick={() => useYard.getState().redo()}>
            {tx('Yinele')}
          </Button>
          <Button variant="primary" data-autofocus onClick={close}>
            {tx('Bitir')}
          </Button>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <Button disabled={full} onClick={easy}>
            {tx('Kolay kur')}
          </Button>
          <Button variant="quiet" disabled={yard.balls.length >= 4} onClick={() => (change(handful(yard)), set({ chosen: yard.next }))}>
            {tx('Bir avuç kar ekle')}
          </Button>
          {ball && (
            <Button variant="quiet" onClick={put}>
              {tx('Üst üste koy')}
            </Button>
          )}
          <Button variant="quiet" onClick={() => useScene.getState().shake()}>
            {tx('Kar küresi')}
          </Button>
          <Button variant="quiet" onClick={() => (change(smooth(yard)), useScene.getState().sweep())}>
            {tx('Karı temizle')}
          </Button>
          {(statue || ball) && (
            <Button variant="quiet" onClick={() => (change(remove(yard, chosen!)), set({ chosen: null }))}>
              {statue ? tx('Heykeli sil') : tx('Topu sil')}
            </Button>
          )}
        </div>
        {all.length > 0 && (
          <div role="radiogroup" aria-label={tx('Seçili parça')} className="mt-2 flex flex-wrap gap-1.5">
            {all.map((o, i) => (
              <label key={o.id} className={chip}>
                <input type="radio" name="snow-piece" className="sr-only" checked={chosen === o.id} onChange={() => set({ chosen: o.id })} />
                {i + 1}. {o.name}
              </label>
            ))}
          </div>
        )}
        {statue && (
          <div role="group" aria-label={tx('Süsler')} className="mt-2 flex flex-wrap items-center gap-1.5">
            {EXTRAS.map((e) => (
              <label key={e} className={chip}>
                <input type="checkbox" className="sr-only" checked={statue.extras.includes(e)} onChange={() => change(toggle(yard, statue.id, e))} />
                {tx(EXTRA[e])}
              </label>
            ))}
            {statue.extras.includes('scarf') &&
              SCARVES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={tx('Atkı rengi: {0}', tx(COLOUR[c]))}
                  title={tx(COLOUR[c])}
                  aria-pressed={statue.scarf === c}
                  onClick={() => change(wear(yard, statue.id, c))}
                  className="h-7 w-7 cursor-pointer rounded-full border border-line-strong aria-pressed:ring-2 aria-pressed:ring-accent"
                  style={{ background: SCARF[c] }}
                />
              ))}
          </div>
        )}
        {!guest && <Switch label={tx('Düzenimi sakla')} description={tx('Kardan adamlar bu bilgisayardaki kasanızda kalır; kapalıyken KUZGUN kapanınca silinir')} checked={keep} onChange={setKeep} />}
        <p role="status" className="min-h-4 text-xs text-ink-dim">
          {said || tx('Kara basıp sürükleyin; topu ötekinin üstünde bırakın. Klavyede ok tuşları yuvarlar, Enter üst üste koyar.')}
        </p>
      </div>
      <div
        ref={area}
        role="application"
        aria-label={tx('Kar alanı')}
        tabIndex={0}
        data-testid="snow-field"
        onPointerDown={press}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={cancel}
        onKeyDown={onKey}
        style={{ height: `${FIELD * 100}%` }}
        className="absolute inset-x-0 bottom-0 cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
      />
    </div>
  );
}
