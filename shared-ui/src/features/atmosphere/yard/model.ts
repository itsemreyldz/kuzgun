// What can be done with snow on the ground: rolled, stacked, dressed, drawn in and wiped. Plain data in, plain data out.
import type { SnowStatue, SnowYard } from '../../../lib/types';

/** The lower part of the page that is snow while something is being built. */
export const FIELD = 0.5;
const COLS = 48;
const ROWS = 12;
/** Sizes are shares of the page's height. */
const FIRST = 0.03;
const LARGEST = 0.105;
/** What one cell of fresh snow adds to the volume of a ball. */
const GAIN = 1.2e-5;
/** A ball bears one that is a little larger than itself, for the way to it makes that one grow. */
const BEARS = 1.12;
export const MOST_STATUES = 3;
export const MOST_BALLS = 4;
const MOST_TRACKS = 48;
const MOST_POINTS = 90;
const MOST_BACK = 30;

export const EXTRAS = ['nose', 'eyes', 'buttons', 'arms', 'hat', 'scarf', 'glasses', 'feather', 'raven'] as const;
export type Extra = (typeof EXTRAS)[number];
export const SCARVES = ['porcelain', 'iris', 'lilac', 'dawn', 'shore'] as const;
export type Scarf = (typeof SCARVES)[number];

export interface Ball {
  id: number;
  /** 0 to 1 over the field; y grows towards the viewer. */
  x: number;
  y: number;
  r: number;
}
export interface Statue {
  id: number;
  x: number;
  y: number;
  /** From the lowest up. */
  balls: number[];
  extras: Extra[];
  scarf: Scarf;
}
/** A furrow: of a ball that was rolled, or of a finger. */
export interface Track {
  kind: 'roll' | 'thin' | 'wide';
  /** x, y, x, y … */
  points: number[];
  r: number;
}
export interface Yard {
  balls: Ball[];
  statues: Statue[];
  tracks: Track[];
  /** What still lies on the field, cell by cell, 0 to 1. */
  depth: number[];
  next: number;
}

export const EMPTY: Yard = { balls: [], statues: [], tracks: [], depth: Array.from({ length: COLS * ROWS }, () => 1), next: 1 };

const hold = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export const scaleAt = (y: number) => 0.72 + 0.28 * y;
/** Where a place of the field is on the page, as a share of its height. */
export const downAt = (y: number) => 1 - FIELD + FIELD * (0.16 + 0.76 * y);
export const fieldAt = (down: number) => hold((down - (1 - FIELD)) / FIELD / 0.76 - 0.16 / 0.76);

/** Middle heights of the balls of a statue above its foot; each sinks a little into the one below. */
export function risers(balls: readonly number[]): number[] {
  let top = 0;
  return balls.map((r, i) => {
    const middle = i ? top + r * 0.72 : r * 0.9;
    top = middle + r * 0.86;
    return middle;
  });
}

const cellsUnder = (x: number, y: number, r: number, aspect: number): number[] => {
  const half = Math.max(0.6, ((r / aspect) * COLS) | 0);
  const [c, row] = [Math.floor(x * COLS), hold(Math.floor(y * ROWS), 0, ROWS - 1)];
  const out: number[] = [];
  for (let i = Math.floor(c - half); i <= c + half; i++) if (i >= 0 && i < COLS) out.push(row * COLS + i);
  return out;
};

/** A handful from beside the field: nobody has to wait for the snow. */
export function handful(yard: Yard, x = 0.5): Yard {
  if (yard.balls.length >= MOST_BALLS) return yard;
  return { ...yard, balls: [...yard.balls, { id: yard.next, x: free(yard, x), y: 0.62, r: FIRST }], next: yard.next + 1 };
}

/** The nearest place where nothing stands. */
function free(yard: Yard, x: number): number {
  const taken = [...yard.balls, ...yard.statues].map((o) => o.x);
  for (let step = 0; step < 12; step++) for (const way of [1, -1]) {
    const at = x + way * step * 0.075;
    if (at > 0.08 && at < 0.92 && taken.every((t) => Math.abs(t - at) > 0.07)) return at;
  }
  return x;
}

/** Rolls a ball to a place. It takes up what lies on the way, leaves a furrow, and grows by exactly that. */
export function roll(yard: Yard, id: number, x: number, y: number, aspect: number): Yard {
  const ball = yard.balls.find((b) => b.id === id);
  if (!ball) return yard;
  const to = { x: hold(x, 0.02, 0.98), y: hold(y) };
  const far = Math.hypot((to.x - ball.x) * aspect, (to.y - ball.y) * FIELD);
  if (far < 0.002) return yard;
  const steps = Math.min(60, Math.ceil(far / 0.02));
  const depth = [...yard.depth];
  let { r } = ball;
  for (let i = 1; i <= steps; i++) {
    const cells = cellsUnder(ball.x + ((to.x - ball.x) * i) / steps, ball.y + ((to.y - ball.y) * i) / steps, r, aspect);
    const taken = cells.reduce((sum, c) => sum + depth[c]! * 0.7, 0);
    r = Math.min(LARGEST, Math.cbrt(r ** 3 + GAIN * taken));
    for (const c of cells) depth[c]! *= 0.3;
  }
  return { ...yard, depth, balls: yard.balls.map((b) => (b.id === id ? { ...b, ...to, r } : b)), tracks: mark(yard.tracks, 'roll', ball.x, ball.y, to.x, to.y, r) };
}

function mark(tracks: Track[], kind: Track['kind'], fromX: number, fromY: number, x: number, y: number, r: number): Track[] {
  const last = tracks.at(-1);
  // A furrow gets wider with the ball: every fifth more begins a new piece of it.
  if (last?.kind === kind && r < last.r * 1.2 && last.points.at(-2) === fromX && last.points.at(-1) === fromY && last.points.length < MOST_POINTS * 2) return [...tracks.slice(0, -1), { ...last, points: [...last.points, x, y] }];
  return [...tracks, { kind, r, points: [fromX, fromY, x, y] }].slice(-MOST_TRACKS);
}

/** A line drawn in the snow; `from` is where the finger was before. */
export const draw = (yard: Yard, kind: 'thin' | 'wide', from: { x: number; y: number }, to: { x: number; y: number }): Yard => ({ ...yard, tracks: mark(yard.tracks, kind, from.x, from.y, hold(to.x), hold(to.y), kind === 'thin' ? 0.006 : 0.017) });

/** Smooths the snow around a place; a line that is crossed becomes two. */
export function wipe(yard: Yard, x: number, y: number, aspect: number): Yard {
  const near = (px: number, py: number) => Math.hypot((px - x) * aspect, (py - y) * FIELD) < 0.035;
  let changed = false;
  const tracks = yard.tracks.flatMap((t) => {
    const parts: number[][] = [[]];
    for (let i = 0; i < t.points.length; i += 2) {
      if (near(t.points[i]!, t.points[i + 1]!)) {
        changed = true;
        parts.push([]);
      } else parts.at(-1)!.push(t.points[i]!, t.points[i + 1]!);
    }
    return parts.length === 1 ? [t] : parts.filter((p) => p.length >= 4).map((points) => ({ ...t, points }));
  });
  return changed ? { ...yard, tracks: tracks.slice(-MOST_TRACKS) } : yard;
}

export interface Seat {
  /** What the ball would lie on: a ball of its own, or the top of a statue. */
  on: number;
  statue: boolean;
  x: number;
  y: number;
  /** Middle of the ball there, above the foot, in heights of the page at that depth. */
  up: number;
  /** Heavier than what is below it: it will not stay. */
  heavy: boolean;
}

/** Where a ball held at `x` and `down` (shares of the page) would come to lie on another one. */
export function seat(yard: Yard, id: number, x: number, down: number, aspect: number): Seat | null {
  const ball = yard.balls.find((b) => b.id === id);
  if (!ball) return null;
  const places = [...yard.balls.filter((b) => b.id !== id).map((b) => ({ on: b.id, statue: false, x: b.x, y: b.y, balls: [b.r] })), ...yard.statues.filter((s) => s.balls.length < 3).map((s) => ({ on: s.id, statue: true, x: s.x, y: s.y, balls: s.balls }))];
  let best: (Seat & { far: number }) | null = null;
  for (const p of places) {
    const up = risers([...p.balls, ball.r]).at(-1)!;
    const s = scaleAt(p.y);
    const side = Math.abs(p.x - x) * aspect;
    const above = downAt(p.y) - down;
    // Beside it on the ground does not count: it has to be held over the lower ball.
    if (side > p.balls[0]! * s * 1.1 || above < p.balls.at(-1)! * s * 0.5 || above > (up + ball.r * 2.2) * s) continue;
    if (!best || side < best.far) best = { on: p.on, statue: p.statue, x: p.x, y: p.y, up, heavy: ball.r > p.balls.at(-1)! * BEARS, far: side };
  }
  return best && { on: best.on, statue: best.statue, x: best.x, y: best.y, up: best.up, heavy: best.heavy };
}

/** Puts a ball down on its seat. One that is too heavy rolls off to the side and stays a ball. */
export function place(yard: Yard, id: number, at: Seat): Yard {
  const ball = yard.balls.find((b) => b.id === id);
  if (!ball) return yard;
  if (at.heavy) {
    const side = at.x > 0.5 ? -1 : 1;
    return { ...yard, balls: yard.balls.map((b) => (b.id === id ? { ...b, x: hold(at.x + side * (ball.r + 0.07), 0.05, 0.95), y: hold(at.y + 0.08) } : b)) };
  }
  // It is pressed a little as it settles.
  const r = ball.r * 0.97;
  if (at.statue) return { ...yard, balls: yard.balls.filter((b) => b.id !== id), statues: yard.statues.map((s) => (s.id === at.on ? { ...s, balls: [...s.balls, r] } : s)) };
  if (yard.statues.length >= MOST_STATUES) return yard;
  const below = yard.balls.find((b) => b.id === at.on)!;
  return { ...yard, balls: yard.balls.filter((b) => b.id !== id && b.id !== at.on), statues: [...yard.statues, { id: below.id, x: below.x, y: below.y, balls: [below.r, r], extras: [], scarf: 'iris' }] };
}

/** The same without dragging: onto the nearest one that will bear it. */
export function placeNearest(yard: Yard, id: number): Yard {
  const ball = yard.balls.find((b) => b.id === id);
  if (!ball) return yard;
  const bears = [...yard.statues.filter((s) => s.balls.length < 3).map((s) => ({ id: s.id, x: s.x, y: s.y, balls: s.balls, statue: true })), ...yard.balls.filter((b) => b.id !== id).map((b) => ({ id: b.id, x: b.x, y: b.y, balls: [b.r], statue: false }))]
    .filter((p) => p.balls.at(-1)! * BEARS >= ball.r)
    .sort((a, b) => Math.abs(a.x - ball.x) - Math.abs(b.x - ball.x))[0];
  return bears ? place(yard, id, { on: bears.id, statue: bears.statue, x: bears.x, y: bears.y, up: 0, heavy: false }) : yard;
}

/** One of three steps: a large ball, a smaller one on it, and the head. */
export function easyStep(yard: Yard): Yard {
  const begun = yard.statues.find((s) => s.balls.length < 3);
  if (begun) return { ...yard, statues: yard.statues.map((s) => (s === begun ? { ...s, balls: [...s.balls, s.balls.at(-1)! * 0.72] } : s)) };
  if (yard.statues.length >= MOST_STATUES) return yard;
  const base = [...yard.balls].sort((a, b) => b.r - a.r)[0];
  if (base && base.r >= 0.05) return { ...yard, balls: yard.balls.filter((b) => b !== base), statues: [...yard.statues, { id: base.id, x: base.x, y: base.y, balls: [base.r, base.r * 0.74], extras: [], scarf: 'iris' }] };
  if (yard.balls.length >= MOST_BALLS) return yard;
  return { ...yard, balls: [...yard.balls, { id: yard.next, x: free(yard, 0.5), y: 0.55, r: 0.085 }], next: yard.next + 1 };
}

export const toggle = (yard: Yard, id: number, extra: Extra): Yard => ({ ...yard, statues: yard.statues.map((s) => (s.id !== id ? s : { ...s, extras: s.extras.includes(extra) ? s.extras.filter((e) => e !== extra) : EXTRAS.filter((e) => e === extra || s.extras.includes(e)) })) });
export const wear = (yard: Yard, id: number, scarf: Scarf): Yard => ({ ...yard, statues: yard.statues.map((s) => (s.id !== id ? s : { ...s, scarf, extras: s.extras.includes('scarf') ? s.extras : EXTRAS.filter((e) => e === 'scarf' || s.extras.includes(e)) })) });
export const remove = (yard: Yard, id: number): Yard => ({ ...yard, statues: yard.statues.filter((s) => s.id !== id), balls: yard.balls.filter((b) => b.id !== id) });
/** The snow is even again; what stands stays. */
export const smooth = (yard: Yard): Yard => ({ ...yard, tracks: [], depth: EMPTY.depth });
/** It goes on snowing: bare places fill. */
export const refill = (yard: Yard, by: number): Yard => (yard.depth.every((d) => d >= 1) ? yard : { ...yard, depth: yard.depth.map((d) => Math.min(1, d + by)) });

/** What was there before each step, up to a limit. The depth of the snow is no step of its own. */
export interface History {
  back: Yard[];
  ahead: Yard[];
}
export const remember = (h: History, was: Yard): History => ({ back: [...h.back, was].slice(-MOST_BACK), ahead: [] });

const thousandths = (v: number) => Math.round(v * 1000);

export const toStored = (yard: Yard): SnowYard => ({ v: 1, statues: yard.statues.map((s) => ({ x: thousandths(s.x), y: thousandths(s.y), balls: s.balls.map(thousandths), extras: s.extras, scarf: s.scarf })) });

/** What the vault holds, taken with care: anything odd is left out, never drawn. */
export function fromStored(kept: SnowYard | null | undefined): Yard {
  const whole = (v: unknown, low: number, high: number) => typeof v === 'number' && Number.isInteger(v) && v >= low && v <= high;
  const good = (s: SnowStatue) => whole(s?.x, 0, 1000) && whole(s.y, 0, 1000) && Array.isArray(s.balls) && s.balls.length >= 2 && s.balls.length <= 3 && s.balls.every((b) => whole(b, 10, 130)) && Array.isArray(s.extras);
  const statues = (Array.isArray(kept?.statues) ? kept.statues : []).filter(good).slice(0, MOST_STATUES);
  return {
    ...EMPTY,
    next: statues.length + 1,
    statues: statues.map((s, i) => ({ id: i + 1, x: s.x / 1000, y: s.y / 1000, balls: s.balls.map((b) => b / 1000), extras: EXTRAS.filter((e) => s.extras.includes(e)), scarf: SCARVES.find((c) => c === s.scarf) ?? 'iris' })),
  };
}
