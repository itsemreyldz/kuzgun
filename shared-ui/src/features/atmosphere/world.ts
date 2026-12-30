// What every environment of a new tab is given, and what it has to be able to do.

/** The top edge of something on the page that snow can lie on. */
export interface Ledge {
  /** The same thing on the page keeps its name when it moves, and its snow with it. */
  key: string;
  x: number;
  y: number;
  w: number;
  /** How high it may pile up, in px. */
  cap: number;
}

/** Where the pointer is over the new tab page. Only its last place is known; nothing is kept. */
export interface Pointer {
  x: number;
  y: number;
  vx: number;
  vy: number;
  inside: boolean;
}

export interface World {
  w: number;
  h: number;
  dark: boolean;
  /** 0 to 1. */
  density: number;
  /** Around 1. */
  speed: number;
  /** -1 (to the left) to 1. */
  wind: number;
  /** How high snow piles up, how fast it melts and how large its flakes are, 0 to 1. */
  pile: number;
  melt: number;
  grain: number;
  /** 1, or less on a computer that could not keep up. */
  quality: number;
  touch: boolean;
  play: boolean;
  ledges: Ledge[];
  pointer: Pointer;
  random: () => number;
}

export interface Effect {
  /** Seconds since the last step, never more than a tenth. */
  step: (dt: number) => void;
  draw: (g: CanvasRenderingContext2D) => void;
  /** Size of the picture relative to the page; soft things need few pixels. */
  scale?: number;
  /** How strongly the whole picture lies on the page. Faint colour drawn faintly loses its hue in steps that can be seen;
   * drawn full and laid on thinly it stays smooth. */
  opacity?: number;
  /** Nothing moves by itself: one picture is enough. */
  still?: boolean;
  /** How long it has to run unseen before a single picture of it looks right, in seconds. */
  warm?: number;
  /** The page changed its size or its ledges. */
  resize?: () => void;
  /** A dial was turned; what lies on the page stays. */
  dialled?: () => void;
  /** The page went from light to dark or back. */
  recolour?: () => void;
  /** What is worth keeping while the page is only out of sight, and taking it up again. */
  keep?: () => Map<string, Float32Array>;
  take?: (kept: Map<string, Float32Array>) => void;
  /** One short gust, as in a glass globe. */
  shake?: () => void;
  press?: (x: number, y: number) => void;
  release?: () => void;
  clear?: () => void;
  /** Things being moved, for the budget and its tests. */
  count: () => number;
}

export const between = (world: Pick<World, 'random'>, low: number, high: number) => low + world.random() * (high - low);

/** How many of something this page gets: by its size, the user's dial and what the computer manages. */
export function budget(world: World, most: number): number {
  const area = Math.min(1.25, (world.w * world.h) / (1280 * 752));
  return Math.max(1, Math.round(most * area * (0.25 + 0.75 * world.density) * world.quality));
}

export function speedOf(p: Pointer): number {
  return Math.hypot(p.vx, p.vy);
}

/** A small picture drawn once and stamped many times. */
export function sprite(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (g) paint(g);
  return canvas;
}

export function glow(size: number, stops: readonly (readonly [number, string])[]): HTMLCanvasElement {
  return sprite(size, size, (g) => {
    const r = size / 2;
    const fill = g.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, colour] of stops) fill.addColorStop(at, colour);
    g.fillStyle = fill;
    g.fillRect(0, 0, size, size);
  });
}
