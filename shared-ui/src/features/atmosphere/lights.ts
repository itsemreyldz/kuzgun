import { between, budget, glow, type Effect, type World } from './world';

interface Fly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  way: number;
  beat: number;
}

/** Faint lights that wander, come to the pointer out of curiosity and keep a little distance. */
export function fireflies(world: World): Effect & { flies: () => Fly[] } {
  let flies: Fly[] = [];
  let clock = 0;
  let light: HTMLCanvasElement | null = null;
  const resize = () => {
    const want = budget(world, 26);
    while (flies.length < want) flies.push({ x: between(world, 0, world.w), y: between(world, world.h * 0.3, world.h), vx: 0, vy: 0, way: world.random() * 6.28, beat: world.random() * 6.28 });
    flies.length = want;
  };
  resize();
  return {
    warm: 2,
    count: () => flies.length,
    flies: () => flies,
    resize,
    recolour: () => (light = null),
    step(dt) {
      clock += dt;
      const p = world.pointer;
      for (const f of flies) {
        f.way += between(world, -2.4, 2.4) * dt;
        let ax = Math.cos(f.way) * 26;
        let ay = Math.sin(f.way) * 18;
        const dx = p.x - f.x;
        const dy = p.y - f.y;
        const far = Math.hypot(dx, dy) || 1;
        if (world.touch && p.inside && far < 230) {
          const pull = far > 64 ? 46 : -150 * (1 - far / 64) - 12;
          ax += (dx / far) * pull;
          ay += (dy / far) * pull;
        }
        // The page's own edges turn them back.
        ax += f.x < 30 ? 40 : f.x > world.w - 30 ? -40 : 0;
        ay += f.y < world.h * 0.2 ? 40 : f.y > world.h - 24 ? -40 : 0;
        f.vx = (f.vx + ax * dt) * (1 - 0.6 * dt);
        f.vy = (f.vy + ay * dt) * (1 - 0.6 * dt);
        f.x += f.vx * world.speed * dt;
        f.y += f.vy * world.speed * dt;
      }
    },
    draw(g) {
      light ??= glow(64, world.dark ? [[0, 'rgba(255,246,190,1)'], [0.12, 'rgba(250,226,120,.9)'], [0.3, 'rgba(232,196,84,.28)'], [1, 'rgba(232,196,84,0)']] : [[0, 'rgba(176,110,8,1)'], [0.14, 'rgba(196,132,20,.85)'], [0.34, 'rgba(226,170,60,.3)'], [1, 'rgba(226,170,60,0)']]);
      for (const f of flies) {
        g.globalAlpha = 0.18 + 0.52 * (0.5 + 0.5 * Math.sin(clock * 1.1 + f.beat)) ** 2;
        g.drawImage(light, f.x - 17, f.y - 17, 34, 34);
      }
      g.globalAlpha = 1;
    },
  };
}

/** Stars of one figure the user joins, and how long it stays, in seconds. */
const FIGURE = 9;
const FIGURE_STAYS = 14;

/** Stars at three depths that shift a little with the pointer, and now and then a falling one. */
export function stars(world: World): Effect & { shift: () => number; figure: () => number } {
  type Star = { x: number; y: number; r: number; depth: number; beat: number };
  let sky: Star[] = [];
  let figure: Star[] = [];
  let figureAge = 0;
  let clock = 0;
  let next = between(world, 6, 16);
  let falling: { x: number; y: number; vx: number; vy: number; age: number } | null = null;
  const at = { x: 0, y: 0 };
  let dot: HTMLCanvasElement | null = null;
  const resize = () => {
    const want = budget(world, 230);
    sky = Array.from({ length: want }, () => {
      const depth = world.random() ** 2;
      return { x: world.random() * world.w, y: world.random() ** 1.35 * world.h * 0.6, r: 0.6 + depth * 1.3, depth, beat: world.random() * 6.28 };
    });
  };
  resize();
  return {
    count: () => sky.length + (falling ? 1 : 0),
    shift: () => at.x,
    figure: () => figure.length,
    resize: () => {
      figure = [];
      resize();
    },
    recolour: () => (dot = null),
    // In the game the stars near a click are joined, one after the other, and the figure fades by itself.
    press(x, y) {
      if (!world.play) return;
      const far = (s: Star) => Math.hypot(s.x + at.x * s.depth - x, s.y + at.y * s.depth - y);
      const next = sky.reduce<Star | null>((best, s) => (!best || far(s) < far(best) ? s : best), null);
      if (!next || far(next) > 90 || figure.at(-1) === next) return;
      figure = [...figure.slice(-(FIGURE - 1)), next];
      figureAge = 0;
    },
    clear: () => void (figure = []),
    step(dt) {
      clock += dt * world.speed;
      if (figure.length && (figureAge += dt) > FIGURE_STAYS) figure = [];
      const p = world.pointer;
      const to = world.touch && p.inside ? { x: (0.5 - p.x / world.w) * 26, y: (0.5 - p.y / world.h) * 14 } : { x: 0, y: 0 };
      const ease = Math.min(1, dt * 2.2);
      at.x += (to.x - at.x) * ease;
      at.y += (to.y - at.y) * ease;
      if (!falling && clock > next) {
        falling = { x: between(world, world.w * 0.15, world.w * 0.85), y: between(world, 10, world.h * 0.25), vx: between(world, 320, 520) * (world.random() < 0.5 ? -1 : 1), vy: between(world, 130, 210), age: 0 };
        next = clock + between(world, 18, 45);
      }
      if (falling) {
        falling.age += dt;
        falling.x += falling.vx * dt;
        falling.y += falling.vy * dt;
        if (falling.age > 0.9) falling = null;
      }
    },
    draw(g) {
      const ink = world.dark ? '236,242,255' : '92,122,206';
      dot ??= glow(16, [[0, `rgba(${ink},1)`], [0.4, `rgba(${ink},.75)`], [1, `rgba(${ink},0)`]]);
      for (const s of sky) {
        g.globalAlpha = (world.dark ? 0.8 : 0.5) * (0.62 + 0.38 * Math.sin(clock * 0.9 + s.beat)) * (0.45 + s.depth * 0.55);
        const r = s.r * 1.7;
        g.drawImage(dot, s.x + at.x * s.depth - r, s.y + at.y * s.depth - r, r * 2, r * 2);
      }
      if (figure.length) {
        g.globalAlpha = Math.min(1, (FIGURE_STAYS - figureAge) / 3) * 0.75;
        g.strokeStyle = `rgb(${ink})`;
        g.lineWidth = 1;
        g.beginPath();
        for (const s of figure) g.lineTo(s.x + at.x * s.depth, s.y + at.y * s.depth);
        g.stroke();
        for (const s of figure) g.drawImage(dot, s.x + at.x * s.depth - 6, s.y + at.y * s.depth - 6, 12, 12);
      }
      g.globalAlpha = 1;
      if (falling) {
        const tail = g.createLinearGradient(falling.x, falling.y, falling.x - falling.vx * 0.2, falling.y - falling.vy * 0.2);
        const seen = Math.sin((falling.age / 0.9) * Math.PI) * 0.8;
        tail.addColorStop(0, `rgba(${ink},${seen.toFixed(3)})`);
        tail.addColorStop(1, `rgba(${ink},0)`);
        g.strokeStyle = tail;
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(falling.x, falling.y);
        g.lineTo(falling.x - falling.vx * 0.2, falling.y - falling.vy * 0.2);
        g.stroke();
      }
    },
  };
}
