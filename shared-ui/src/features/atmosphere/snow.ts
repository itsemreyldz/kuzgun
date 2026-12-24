import { between, budget, glow, speedOf, sprite, type Effect, type Ledge, type World } from './world';

/** Width of one column of lying snow, in px. */
const COLUMN = 4;
const MOST = 210;
/** Grains thrown up by the pointer or a snowball. */
const MOST_LOOSE = 90;
const HELD = 16;
/** The pointer carries snow this far, then it falls. */
const CARRY = 170;
const FAST = 900;

interface Flake {
  x: number;
  y: number;
  r: number;
  /** 0 far away, 1 near: near ones are larger, faster and the only ones that settle. */
  near: number;
  sway: number;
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

/** A flake on a light page: white, and seen by the soft blue shade under it instead of a line around it. */
const shaded = () =>
  sprite(24, 24, (b) => {
    for (const [y, r, inner, outer] of [[13.6, 10.4, 'rgba(92,126,178,.5)', 'rgba(92,126,178,0)'], [10.8, 8.6, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)']] as const) {
      const fill = b.createRadialGradient(12, y, 0, 12, y, r);
      fill.addColorStop(0, inner);
      fill.addColorStop(0.55, inner);
      fill.addColorStop(1, outer);
      b.fillStyle = fill;
      b.fillRect(0, 0, 24, 24);
    }
  });

export function snow(world: World): Effect & { heaps: () => Heap[]; held: () => number } {
  let flakes: Flake[] = [];
  let loose: Grain[] = [];
  let held: { dx: number; dy: number; r: number }[] = [];
  let carried = 0;
  let ball: { x: number; y: number; vx: number; vy: number; r: number; free: boolean } | null = null;
  let heaps: Heap[] = [];
  let clock = 0;
  let stamp: HTMLCanvasElement | null = null;

  const fresh = (anywhere: boolean): Flake => {
    const near = world.random() ** 1.6;
    return { x: between(world, -40, world.w + 40), y: anywhere ? between(world, -20, world.h) : between(world, -60, -6), r: 0.9 + near * 2.7, near, sway: world.random() * 6.28 };
  };
  const heapOf = (ledge: Ledge, old?: Heap): Heap => {
    const n = Math.max(1, Math.ceil(ledge.w / COLUMN));
    if (old && old.snow.length === n) return { ...ledge, snow: old.snow, lid: old.lid };
    const phase = world.random() * 9;
    const lid = Float32Array.from({ length: n }, (_, i) => {
      const edge = Math.min(1, Math.min(i + 0.6, n - i - 0.4) / 5);
      return ledge.cap * edge * (0.66 + 0.2 * Math.sin(i / 9 + phase) + 0.14 * Math.sin(i / 3.7 + phase * 2));
    });
    return { ...ledge, snow: new Float32Array(n), lid };
  };
  const resize = () => {
    const ground: Ledge = { x: 0, y: world.h, w: world.w, cap: 26 };
    heaps = [...world.ledges, ground].map((ledge, i, all) => heapOf(ledge, i === all.length - 1 ? heaps.at(-1) : heaps[i]));
    const want = budget(world, MOST);
    while (flakes.length < want) flakes.push(fresh(true));
    flakes.length = want;
  };
  resize();

  const lay = (heap: Heap, x: number, amount: number) => {
    const at = Math.floor((x - heap.x) / COLUMN);
    for (let d = -2; d <= 2; d++) {
      const i = at + d;
      if (i >= 0 && i < heap.snow.length) heap.snow[i] = Math.min(heap.lid[i]!, heap.snow[i]! + amount * (1 - Math.abs(d) * 0.3));
    }
  };
  const throwUp = (x: number, y: number, vx: number, vy: number, n: number) => {
    for (let i = 0; i < n && loose.length < MOST_LOOSE; i++) loose.push({ x: x + between(world, -5, 5), y, vx: vx + between(world, -45, 45), vy: vy + between(world, -90, -10), r: between(world, 0.8, 2.2) });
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
          if (side >= 0 && side < heap.snow.length) heap.snow[side] = Math.min(heap.lid[side]! * 1.15, heap.snow[side]! + taken * 0.35);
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

  return {
    warm: 26,
    count: () => flakes.length + loose.length + held.length,
    heaps: () => heaps,
    held: () => held.length,
    resize,
    step(dt) {
      clock += dt;
      const gust = world.wind * 70 + Math.sin(clock * 0.31) * 9 + Math.sin(clock * 0.83) * 5;
      for (const f of flakes) {
        const before = f.y;
        f.y += (16 + f.near * 46) * world.speed * dt;
        f.x += (gust * (0.35 + f.near * 0.75) + Math.sin(clock * 1.3 + f.sway) * 7) * dt * world.speed;
        const heap = f.near > 0.3 ? meets(f.x, before, f.y) : null;
        if (heap) lay(heap, f.x, 0.8 + f.near * 1.6);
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
      for (const heap of heaps) {
        const { snow: s } = heap;
        for (let i = 0; i < s.length; i++) {
          // It melts slowly, and a step steeper than its own width slides down.
          s[i] = Math.max(0, s[i]! - 0.025 * dt);
          const next = i + 1 < s.length ? s[i + 1]! : s[i]!;
          const slip = (Math.abs(s[i]! - next) - COLUMN * 0.6) * 0.25;
          if (slip > 0) {
            const down = s[i]! > next ? 1 : -1;
            s[i]! -= slip * down;
            s[i + 1]! += slip * down;
          }
        }
      }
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
      // On a light picture white snow needs its own shade to be seen.
      stamp ??= world.dark ? glow(24, [[0, 'rgba(255,255,255,.95)'], [0.45, 'rgba(240,246,255,.8)'], [1, 'rgba(230,240,255,0)']]) : shaded();
      const dot = (x: number, y: number, r: number) => g.drawImage(stamp!, x - r * 1.7, y - r * 1.7, r * 3.4, r * 3.4);
      for (const f of flakes) {
        g.globalAlpha = 0.35 + f.near * 0.6;
        dot(f.x, f.y, f.r);
      }
      g.globalAlpha = 1;
      for (const heap of heaps) {
        g.beginPath();
        g.moveTo(heap.x, heap.y);
        heap.snow.forEach((s, i) => g.lineTo(heap.x + i * COLUMN + COLUMN / 2, heap.y - s));
        g.lineTo(heap.x + heap.w, heap.y);
        g.closePath();
        g.fillStyle = world.dark ? 'rgba(226,234,246,.94)' : '#fff';
        g.fill();
        if (!world.dark) {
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
