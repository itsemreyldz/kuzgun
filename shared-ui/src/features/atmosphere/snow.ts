import { flakeStamps, softFlake } from './flakes';
import { between, budget, speedOf, type Effect, type Ledge, type World } from './world';

/** Width of one column of lying snow, in px. */
const COLUMN = 4;
const MOST = 210;
/** Grains in the air that are not flakes: thrown up, shaken off, fallen over an edge. */
const MOST_LOOSE = 140;
const HELD = 16;
/** The pointer carries snow this far, then it falls. */
const CARRY = 170;
const FAST = 900;
/** Snow higher than this at the end of a ledge goes over it, in px. */
const EDGE = 2.4;
/** How long a shaken globe takes to settle, in seconds. */
const SHAKE = 1.7;

interface Flake {
  x: number;
  y: number;
  r: number;
  /** 0 far away, 1 near: near ones are larger, faster and the only ones that settle. */
  near: number;
  /** Its own beat, breadth and turning, so that no two fall alike. */
  sway: number;
  pace: number;
  wide: number;
  turn: number;
  kind: number;
}
interface Grain {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}
export interface Heap extends Ledge {
  snow: Float32Array;
  /** Uneven by nature: how much each column can take. */
  lid: Float32Array;
}
/** Lying snow by the ledge it lies on, for a page that is only out of sight. */
export type Lying = Map<string, Float32Array>;

/** The same snow on a ledge that became wider or narrower: spread, not cut off. */
export function spread(snow: Float32Array, n: number): Float32Array {
  if (snow.length === n) return snow;
  return Float32Array.from({ length: n }, (_, i) => {
    const at = n === 1 ? 0 : (i / (n - 1)) * (snow.length - 1);
    const low = Math.floor(at);
    return snow[low]! + ((snow[low + 1] ?? snow[low]!) - snow[low]!) * (at - low);
  });
}

export function snow(world: World): Effect & { heaps: () => Heap[]; held: () => number } {
  let flakes: Flake[] = [];
  let loose: Grain[] = [];
  let held: { dx: number; dy: number; r: number }[] = [];
  let carried = 0;
  let ball: { x: number; y: number; vx: number; vy: number; r: number; free: boolean } | null = null;
  let heaps: Heap[] = [];
  let clock = 0;
  let shaken = 0;
  let squall = { left: 0, force: 0, next: between(world, 5, 14) };
  let stamps: { soft: HTMLCanvasElement; near: HTMLCanvasElement[] } | null = null;

  const fresh = (anywhere: boolean): Flake => {
    const near = world.random() ** 1.6;
    return {
      x: between(world, -40, world.w + 40),
      y: anywhere ? between(world, -20, world.h) : between(world, -60, -6),
      r: (0.9 + near * 2.7) * (0.6 + 0.8 * world.grain),
      near,
      sway: world.random() * 6.28,
      pace: between(world, 0.7, 1.9),
      wide: between(world, 3, 12),
      turn: between(world, -1.2, 1.2),
      kind: Math.floor(world.random() * 6),
    };
  };
  const heapOf = (ledge: Ledge, lying?: Float32Array): Heap => {
    const n = Math.max(1, Math.ceil(ledge.w / COLUMN));
    const phase = world.random() * 9;
    const high = ledge.cap * (0.35 + 1.3 * world.pile);
    const lid = Float32Array.from({ length: n }, (_, i) => {
      // Thinner towards the end, never nothing: that is where it goes over.
      const edge = 0.34 + 0.66 * Math.min(1, Math.min(i + 0.6, n - i - 0.4) / 5);
      return high * edge * (0.66 + 0.2 * Math.sin(i / 9 + phase) + 0.14 * Math.sin(i / 3.7 + phase * 2));
    });
    return { ...ledge, snow: lying ? spread(lying, n) : new Float32Array(n), lid };
  };
  const throwUp = (x: number, y: number, vx: number, vy: number, n: number) => {
    for (let i = 0; i < n && loose.length < MOST_LOOSE; i++) loose.push({ x: x + between(world, -5, 5), y, vx: vx + between(world, -45, 45), vy: vy + between(world, -90, -10), r: between(world, 0.8, 2.2) });
  };
  /** What lay on something that is gone falls; it does not stay in the air. */
  const letGo = (heap: Heap, share = 1) => {
    const every = Math.max(1, Math.round(heap.snow.length / 26));
    for (let i = 0; i < heap.snow.length; i += every) {
      if (heap.snow[i]! < 0.8 || loose.length >= MOST_LOOSE) continue;
      loose.push({ x: heap.x + i * COLUMN, y: heap.y - heap.snow[i]! / 2, vx: between(world, -14, 14), vy: between(world, 0, 30), r: between(world, 1, 2.4) });
    }
    for (let i = 0; i < heap.snow.length; i++) heap.snow[i]! *= 1 - share;
  };
  const resize = (kept?: Lying) => {
    const before = new Map(heaps.map((h) => [h.key, h]));
    const all: Ledge[] = [...world.ledges, { key: 'ground', x: 0, y: world.h, w: world.w, cap: 26 }];
    heaps = all.map((ledge) => {
      const old = before.get(ledge.key);
      before.delete(ledge.key);
      return heapOf(ledge, kept?.get(ledge.key) ?? old?.snow);
    });
    before.forEach((gone) => letGo(gone));
    const want = budget(world, MOST);
    while (flakes.length < want) flakes.push(fresh(true));
    flakes.length = want;
  };
  resize();

  const lay = (heap: Heap, x: number, amount: number) => {
    const at = Math.floor((x - heap.x) / COLUMN);
    for (let d = -2; d <= 2; d++) {
      const i = at + d;
      if (i >= 0 && i < heap.snow.length) heap.snow[i] = Math.max(heap.snow[i]!, Math.min(heap.lid[i]!, heap.snow[i]! + amount * (1 - Math.abs(d) * 0.3)));
    }
  };
  /** Whether something falling from `before` to `y` met lying snow. */
  const meets = (x: number, before: number, y: number): Heap | null => {
    for (const heap of heaps) {
      if (x < heap.x || x >= heap.x + heap.w) continue;
      const top = heap.y - heap.snow[Math.min(heap.snow.length - 1, Math.floor((x - heap.x) / COLUMN))]!;
      if (before <= top + 2 && y >= top) return heap;
    }
    return null;
  };

  const brush = (dt: number) => {
    const p = world.pointer;
    const speed = speedOf(p);
    if (!world.touch || !p.inside) return void (held.length && drop());
    if (speed > 12) {
      for (const heap of heaps) {
        if (p.y < heap.y - heap.cap - 14 || p.y > heap.y + 12) continue;
        const from = Math.max(0, Math.floor((p.x - 15 - heap.x) / COLUMN));
        const to = Math.min(heap.snow.length - 1, Math.floor((p.x + 15 - heap.x) / COLUMN));
        let moved = 0;
        for (let i = from; i <= to; i++) {
          const taken = Math.min(heap.snow[i]!, (18 + speed * 0.12) * dt);
          heap.snow[i]! -= taken;
          moved += taken;
          // Some of it is pushed aside.
          const side = i + Math.sign(p.vx) * 6;
          if (side >= 0 && side < heap.snow.length) heap.snow[side] = Math.min(Math.max(heap.snow[side]!, heap.lid[side]! * 1.15), heap.snow[side]! + taken * 0.35);
        }
        if (moved > 0.4) {
          throwUp(p.x, heap.y - 6, p.vx * 0.35, Math.min(0, p.vy) * 0.3, Math.ceil(moved / 2));
          if (speed < FAST / 2 && held.length < HELD) held.push({ dx: between(world, -9, 9), dy: between(world, 6, 17), r: between(world, 1, 2.3) });
        }
      }
    }
    if (!held.length) return void (carried = 0);
    carried += speed * dt;
    if (speed > FAST || carried > CARRY) drop();
  };
  function drop() {
    const p = world.pointer;
    for (const g of held) if (loose.length < MOST_LOOSE) loose.push({ x: p.x + g.dx, y: p.y + g.dy, vx: p.vx * 0.3, vy: p.vy * 0.2, r: g.r });
    held = [];
    carried = 0;
  }

  const roll = (dt: number) => {
    if (!ball) return;
    if (!ball.free) {
      const p = world.pointer;
      Object.assign(ball, { x: p.x, y: p.y, vx: p.vx, vy: p.vy, r: Math.min(13, ball.r + 9 * dt) });
      return;
    }
    const before = ball.y;
    ball.vy += 900 * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    const heap = ball.vy > 0 ? meets(ball.x, before, ball.y + ball.r * 0.6) : null;
    if (heap || ball.x < 0 || ball.x > world.w || ball.y > world.h) {
      throwUp(Math.min(world.w, Math.max(0, ball.x)), Math.min(world.h, ball.y), ball.vx * 0.2, -60, Math.round(ball.r * 2));
      if (heap) lay(heap, ball.x, ball.r * 0.5);
      ball = null;
    }
  };

  /** Lying snow melts by the dial, slides where it is steep, and goes over the end of a ledge. */
  const settle = (dt: number) => {
    for (const heap of heaps) {
      const s = heap.snow;
      for (let i = 0; i < s.length; i++) {
        s[i] = Math.max(0, s[i]! - (0.005 + 0.12 * world.melt ** 2) * dt - Math.max(0, s[i]! - heap.lid[i]! * 1.2) * dt * 0.4);
        const next = i + 1 < s.length ? s[i + 1]! : s[i]!;
        const slip = (Math.abs(s[i]! - next) - COLUMN * 0.6) * 0.25;
        if (slip > 0) {
          const down = s[i]! > next ? 1 : -1;
          s[i]! -= slip * down;
          s[i + 1]! += slip * down;
        }
      }
      if (heap.key === 'ground' || loose.length >= MOST_LOOSE) continue;
      for (const [i, way] of [[0, -1], [s.length - 1, 1]] as const) {
        if (s[i]! < EDGE || world.random() > dt * 1.4) continue;
        loose.push({ x: heap.x + (way < 0 ? -1 : heap.w + 1), y: heap.y - 1, vx: way * between(world, 4, 18), vy: 0, r: between(world, 1, 2.2) });
        s[i]! -= 0.9;
      }
    }
  };

  /** The wind of this moment: slow waves, now and then a squall, and the hand that shook the globe. */
  const blow = (dt: number): number => {
    if ((squall.next -= dt) < 0) squall = { left: between(world, 0.8, 2.6), force: between(world, 0.4, 1) * (world.random() < 0.8 ? Math.sign(world.wind || 1) : -1), next: between(world, 7, 22) };
    squall.left -= dt;
    const gust = squall.left > 0 ? squall.force * (14 + Math.abs(world.wind) * 90) * Math.min(1, squall.left * 2) : 0;
    return world.wind * 70 + Math.sin(clock * 0.31) * 9 + Math.sin(clock * 0.83) * 5 + gust;
  };

  return {
    warm: 26,
    count: () => flakes.length + loose.length + held.length,
    heaps: () => heaps,
    held: () => held.length,
    resize: () => resize(),
    keep: () => new Map(heaps.map((h) => [h.key, h.snow])),
    take: (kept) => resize(kept),
    dialled: () => {
      resize();
      for (const f of flakes) f.r = (0.9 + f.near * 2.7) * (0.6 + 0.8 * world.grain);
    },
    recolour: () => (stamps = null),
    shake() {
      shaken = SHAKE;
      for (const heap of heaps) letGo(heap, 0.45);
      for (const l of loose) Object.assign(l, { vx: between(world, -260, 260), vy: between(world, -420, -120) });
    },
    step(dt) {
      clock += dt;
      shaken = Math.max(0, shaken - dt);
      const gust = blow(dt);
      const lift = shaken / SHAKE;
      for (const f of flakes) {
        const before = f.y;
        f.y += ((16 + f.near * 46) * (1 + 0.22 * Math.sin(clock * 0.6 + f.kind + f.sway)) * world.speed - lift * (150 + f.near * 260) * Math.cos(f.sway)) * dt;
        f.x += ((gust * (0.35 + f.near * 0.75) + Math.sin(clock * f.pace + f.sway) * f.wide) * world.speed + lift * Math.sin(f.sway) * 340) * dt;
        const heap = f.near > 0.3 ? meets(f.x, before, f.y) : null;
        if (heap) lay(heap, f.x, (0.5 + f.near * 1.2) * (0.5 + 1.1 * world.pile));
        if (heap || f.y > world.h + 6) Object.assign(f, fresh(false));
        else if (f.x < -50) f.x = world.w + 40;
        else if (f.x > world.w + 50) f.x = -40;
      }
      loose = loose.filter((g) => {
        const before = g.y;
        g.vy += 420 * dt;
        g.vx += (gust - g.vx) * Math.min(1, dt * 1.6);
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        const heap = g.vy > 0 ? meets(g.x, before, g.y) : null;
        if (heap) lay(heap, g.x, 0.3);
        return !heap && g.y < world.h + 4;
      });
      settle(dt);
      brush(dt);
      roll(dt);
    },
    press(x, y) {
      if (world.play) ball = { x, y, vx: 0, vy: 0, r: 5, free: false };
    },
    release() {
      if (ball) ball.free = true;
    },
    clear() {
      for (const heap of heaps) heap.snow.fill(0);
      held = [];
      loose = [];
      ball = null;
    },
    draw(g) {
      stamps ??= { soft: softFlake(world.dark), near: flakeStamps(world.dark) };
      const { soft, near } = stamps;
      g.imageSmoothingQuality = 'high';
      const dot = (x: number, y: number, r: number) => g.drawImage(soft, x - r * 1.7, y - r * 1.7, r * 3.4, r * 3.4);
      for (const f of flakes) {
        g.globalAlpha = 0.3 + f.near * 0.65;
        if (f.near < 0.72) dot(f.x, f.y, f.r);
        else {
          // The nearest show their arms, each its own, turning as they come down.
          const at = g.getTransform();
          const size = f.r * 4.4;
          g.translate(f.x, f.y);
          g.rotate(f.sway + clock * f.turn);
          g.drawImage(near[f.kind]!, -size / 2, -size / 2, size, size);
          g.setTransform(at);
        }
      }
      g.globalAlpha = 1;
      for (const heap of heaps) {
        const s = heap.snow;
        g.beginPath();
        g.moveTo(heap.x, heap.y);
        g.lineTo(heap.x, heap.y - s[0]!);
        for (let i = 0; i < s.length; i++) {
          const x = heap.x + i * COLUMN + COLUMN / 2;
          const next = s[Math.min(s.length - 1, i + 1)]!;
          g.quadraticCurveTo(x, heap.y - s[i]!, x + COLUMN / 2, heap.y - (s[i]! + next) / 2);
        }
        g.lineTo(heap.x + heap.w, heap.y);
        g.closePath();
        g.fillStyle = world.dark ? 'rgba(226,234,246,.94)' : '#fff';
        g.fill();
        if (!world.dark) {
          // On a light picture white snow needs its own shade to be seen.
          g.strokeStyle = 'rgba(112,134,168,.35)';
          g.lineWidth = 1;
          g.stroke();
        }
      }
      for (const l of loose) dot(l.x, l.y, l.r);
      for (const l of held) dot(world.pointer.x + l.dx, world.pointer.y + l.dy, l.r);
      if (ball) dot(ball.x, ball.y, ball.r);
    },
  };
}
