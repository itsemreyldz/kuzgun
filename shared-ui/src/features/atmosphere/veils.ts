import { between, budget, glow, sprite, type Effect, type World } from './world';

/** Slow curtains of light in the upper sky, one column of dots to a fold: stretched over the page they have no seams. */
export function aurora(world: World): Effect {
  let clock = between(world, 0, 90);
  const curtains = [
    { colour: world.dark ? '64,232,172' : '112,226,190', top: 0.02, tall: 0.4, sway: 0.9 },
    { colour: world.dark ? '80,170,250' : '130,190,255', top: -0.04, tall: 0.46, sway: 0.62 },
    { colour: world.dark ? '172,122,248' : '206,168,255', top: 0.06, tall: 0.32, sway: 1.25 },
  ];
  const FOLDS = 72;
  const TALL = 96;
  let sheet: HTMLCanvasElement | null = null;
  return {
    scale: 0.25,
    get opacity() {
      return (world.dark ? 0.44 : 0.5) * (0.4 + 0.6 * world.density);
    },
    count: () => curtains.length * FOLDS,
    step(dt) {
      clock += dt * world.speed;
    },
    draw(g) {
      sheet ??= sprite(FOLDS, TALL, () => {});
      const own = sheet.getContext('2d');
      if (!own) return;
      own.setTransform(1, 0, 0, 1, 0, 0);
      own.clearRect(0, 0, FOLDS, TALL);
      for (const [n, c] of curtains.entries()) {
        // Bright along its lower hem, and up from there it thins out for a long way.
        const fade = own.createLinearGradient(0, 0, 0, 1);
        for (const [at, a] of [[0, 0], [0.3, 0.16], [0.6, 0.52], [0.78, 0.8], [0.88, 0.5], [1, 0]] as const) fade.addColorStop(at, `rgba(${c.colour},${a})`);
        own.fillStyle = fade;
        for (let i = 0; i < FOLDS; i++) {
          const a = i / FOLDS;
          const fold = Math.sin(a * 7 * c.sway + clock * 0.13 + n * 2.1) + 0.6 * Math.sin(a * 15 + clock * 0.21 * c.sway + n);
          own.globalAlpha = 0.3 + 0.7 * Math.sin(a * 9 + clock * 0.17 + n * 1.7) ** 2;
          own.setTransform(1, 0, 0, TALL * (c.tall + 0.05 * fold), i, TALL * (c.top + 0.05 * fold));
          own.fillRect(0, 0, 1, 1);
        }
      }
      own.globalAlpha = 1;
      g.imageSmoothingQuality = 'high';
      g.drawImage(sheet, 0, 0, world.w, world.h);
    },
  };
}

interface Puff {
  x: number;
  y: number;
  dx: number;
  dy: number;
  r: number;
  pace: number;
}

/** Low fog that opens around the pointer and closes again behind it. */
export function fog(world: World): Effect & { puffs: () => Puff[] } {
  let puffs: Puff[] = [];
  let soft: HTMLCanvasElement | null = null;
  const resize = () => {
    const want = budget(world, 24);
    while (puffs.length < want) puffs.push({ x: between(world, -0.1, 1.1), y: 0.42 + 0.56 * world.random() ** 0.8, dx: 0, dy: 0, r: between(world, 130, 260), pace: between(world, 0.4, 1) });
    puffs.length = want;
  };
  resize();
  return {
    scale: 0.2,
    count: () => puffs.length,
    puffs: () => puffs,
    resize,
    step(dt) {
      const p = world.pointer;
      for (const f of puffs) {
        f.x += ((7 + world.wind * 42) * f.pace * world.speed * dt) / world.w;
        const edge = f.r / world.w;
        if (f.x > 1 + edge) f.x = -edge;
        else if (f.x < -edge) f.x = 1 + edge;
        const ax = f.x * world.w + f.dx - p.x;
        const ay = f.y * world.h + f.dy - p.y;
        const far = Math.hypot(ax, ay) || 1;
        const reach = f.r * 0.85;
        if (world.touch && p.inside && far < reach) {
          const push = (1 - far / reach) * 420 * dt;
          f.dx += (ax / far) * push;
          f.dy += (ay / far) * push * 0.6;
        }
        const back = Math.exp(-0.45 * dt);
        f.dx *= back;
        f.dy *= back;
      }
    },
    draw(g) {
      const ink = world.dark ? '196,208,228' : '255,255,255';
      soft ??= glow(128, [[0, `rgba(${ink},.5)`], [0.5, `rgba(${ink},.2)`], [1, `rgba(${ink},0)`]]);
      g.globalAlpha = (world.dark ? 0.26 : 0.6) * (0.5 + 0.5 * world.density);
      for (const f of puffs) g.drawImage(soft, f.x * world.w + f.dx - f.r, f.y * world.h + f.dy - f.r * 0.55, f.r * 2, f.r * 1.1);
      g.globalAlpha = 1;
    },
  };
}

type Tone = readonly [hour: number, top: readonly number[], foot: readonly number[], strength: number];
const DAY: readonly Tone[] = [
  [0, [16, 24, 62], [28, 34, 74], 0.3],
  [5, [38, 44, 96], [120, 84, 110], 0.26],
  [7, [120, 150, 214], [250, 186, 140], 0.2],
  [10, [160, 205, 250], [255, 244, 220], 0.1],
  [15, [165, 205, 245], [255, 236, 200], 0.1],
  [18, [150, 130, 190], [255, 160, 96], 0.24],
  [20, [58, 52, 112], [170, 92, 104], 0.28],
  [22, [20, 28, 68], [36, 38, 80], 0.3],
  [24, [16, 24, 62], [28, 34, 74], 0.3],
];

/** The same hours for a light page: as pale as the page, so that evening is a colour and not a grey film. */
const PALE: readonly Tone[] = [
  [0, [164, 184, 242], [208, 204, 244], 0.46],
  [5, [186, 186, 240], [246, 204, 216], 0.44],
  [7, [172, 204, 250], [255, 212, 176], 0.42],
  [10, [184, 220, 254], [255, 246, 224], 0.3],
  [15, [184, 216, 250], [255, 240, 208], 0.3],
  [18, [206, 188, 236], [255, 198, 156], 0.46],
  [20, [182, 178, 238], [244, 194, 208], 0.46],
  [22, [168, 184, 242], [210, 204, 244], 0.46],
  [24, [164, 184, 242], [208, 204, 244], 0.46],
];

/** The tone of an hour (0 to 24), blended between the ones above. */
export function toneAt(hour: number, dark = true): { top: number[]; foot: number[]; strength: number } {
  const tones = dark ? DAY : PALE;
  const i = Math.max(1, tones.findIndex((t) => t[0] >= hour));
  const [a, b] = [tones[i - 1]!, tones[i]!];
  const t = (hour - a[0]) / (b[0] - a[0]);
  const mix = (x: readonly number[], y: readonly number[]) => x.map((v, n) => Math.round(v + (y[n]! - v) * t));
  return { top: mix(a[1], b[1]), foot: mix(a[2], b[2]), strength: a[3] + (b[3] - a[3]) * t };
}

/** Where the sun, or the moon after it, stands: from the left edge at six to the right edge twelve hours later. */
export function lightAt(hour: number): { x: number; y: number; sun: boolean } {
  const sun = hour >= 6 && hour < 18;
  const way = ((hour + 18) % 12) / 12;
  return { x: 0.08 + 0.84 * way, y: 0.44 - 0.36 * Math.sin(way * Math.PI), sun };
}

/** The light of the hour, from this computer's own clock. Nothing moves; it is drawn again when the page is looked at. */
export function daylight(world: World, now: () => Date = () => new Date()): Effect {
  const most = 0.5;
  return {
    still: true,
    scale: 0.25,
    opacity: most,
    count: () => 1,
    step: () => {},
    draw(g) {
      const time = now();
      const hour = time.getHours() + time.getMinutes() / 60;
      const { top, foot, strength } = toneAt(hour, world.dark);
      const alpha = Math.min(1, (strength * (0.4 + 0.6 * world.density)) / most);
      const wash = g.createLinearGradient(0, 0, 0, world.h);
      wash.addColorStop(0, `rgba(${top.join()},${alpha.toFixed(3)})`);
      wash.addColorStop(1, `rgba(${foot.join()},${alpha.toFixed(3)})`);
      g.fillStyle = wash;
      g.fillRect(0, 0, world.w, world.h);
      const { x, y, sun } = lightAt(hour);
      const reach = Math.max(world.w, world.h) * (sun ? 0.55 : 0.38);
      const shine = g.createRadialGradient(x * world.w, y * world.h, 0, x * world.w, y * world.h, reach);
      const ink = sun ? '255,238,196' : world.dark ? '178,200,255' : '255,255,255';
      const bright = (world.dark ? 0.42 : 0.8) * (0.4 + 0.6 * world.density);
      for (const [at, a] of [[0, 1], [0.12, 0.62], [0.4, 0.2], [1, 0]] as const) shine.addColorStop(at, `rgba(${ink},${(a * bright).toFixed(3)})`);
      g.fillStyle = shine;
      g.fillRect(0, 0, world.w, world.h);
    },
  };
}
