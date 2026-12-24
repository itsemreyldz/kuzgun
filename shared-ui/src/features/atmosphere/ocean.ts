import { between, speedOf, type Effect, type World } from './world';

/** The water in front: the lower quarter of the page, below hills and cliffs of the pictures that have them. */
export const SHORE = 0.73;
const ACROSS = 168;
const DOWN = 58;

/** Rings and glints on water: one small sheet of heights, stepped by the wave equation and damped until it is flat again. */
export function ocean(world: World): Effect & { energy: () => number } {
  let now = new Float32Array(ACROSS * DOWN);
  let past = new Float32Array(ACROSS * DOWN);
  let owed = 0;
  let breeze = 0;
  // Short level strokes of light, as the picture of the coast has them, each with its own slow breath.
  const glints = Array.from({ length: 34 }, () => {
    const near = world.random();
    return { x: world.random(), y: SHORE + 0.05 + (0.93 - SHORE) * near, long: 16 + near * between(world, 20, 74), beat: world.random() * 6.28, pace: between(world, 0.35, 0.8) };
  });
  let clock = 0;
  let sheet: { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D; image: ImageData } | null = null;

  const touch = (x: number, y: number, force: number) => {
    const cx = Math.round((x / world.w) * ACROSS);
    const cy = Math.round(((y / world.h - SHORE) / (1 - SHORE)) * DOWN);
    // A wide soft push: a sharp one leaves a weave of its own inside the ring.
    for (let j = Math.max(1, cy - 6); j <= Math.min(DOWN - 2, cy + 6); j++)
      for (let i = Math.max(1, cx - 6); i <= Math.min(ACROSS - 2, cx + 6); i++) now[j * ACROSS + i]! += force * 0.5 * Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / 7);
  };
  const ripple = () => {
    for (let j = 1; j < DOWN - 1; j++) {
      for (let i = 1; i < ACROSS - 1; i++) {
        const k = j * ACROSS + i;
        // Twice as far across as down: seen from the shore, rings are flat.
        const pull = (now[k - 1]! + now[k + 1]!) * 0.36 + (now[k - ACROSS]! + now[k + ACROSS]!) * 0.14 - now[k]!;
        past[k] = (now[k]! * 2 - past[k]! + pull * 0.5) * 0.972;
      }
    }
    [now, past] = [past, now];
  };

  return {
    warm: 5,
    count: () => ACROSS * DOWN,
    energy: () => now.reduce((sum, v) => sum + v * v, 0),
    step(dt) {
      clock += dt * world.speed;
      const p = world.pointer;
      const speed = speedOf(p);
      if (world.touch && p.inside && speed > 25 && p.y > world.h * SHORE) touch(p.x, p.y, Math.min(1.5, 0.25 + speed * 0.0012));
      breeze += dt * world.speed * (0.3 + 1.5 * world.density);
      for (; breeze >= 1; breeze--) touch(between(world, 0, world.w), between(world, world.h * SHORE, world.h), between(world, 0.4, 1));
      // The water keeps its own even pace, however often it is drawn.
      owed = Math.min(4, owed + dt * 34 * world.speed);
      for (; owed >= 1; owed--) ripple();
    },
    clear() {
      now.fill(0);
      past.fill(0);
    },
    draw(g) {
      if (!sheet) {
        const canvas = document.createElement('canvas');
        canvas.width = ACROSS;
        canvas.height = DOWN;
        const own = canvas.getContext('2d');
        if (!own) return;
        sheet = { canvas, g: own, image: own.createImageData(ACROSS, DOWN) };
      }
      const { data } = sheet.image;
      for (let j = 0; j < DOWN; j++) {
        // Nothing at the shore line itself, full strength towards the viewer.
        const near = Math.min(1, j / 20);
        for (let i = 0; i < ACROSS; i++) {
          const k = j * ACROSS + i;
          const slope = (i ? now[k]! - now[k - 1]! : 0) + (j ? now[k]! - now[k - ACROSS]! : 0);
          const lit = slope > 0;
          const o = k * 4;
          data[o] = lit ? 255 : 18;
          data[o + 1] = lit ? 255 : 78;
          data[o + 2] = lit ? 255 : 120;
          data[o + 3] = Math.min(lit ? 120 : 58, Math.abs(slope) * (lit ? 760 : 380)) * near;
        }
      }
      sheet.g.putImageData(sheet.image, 0, 0);
      g.imageSmoothingQuality = 'high';
      g.drawImage(sheet.canvas, 0, world.h * SHORE, world.w, world.h * (1 - SHORE));
      g.fillStyle = '#fff';
      for (const s of glints) {
        const seen = Math.sin(clock * s.pace + s.beat);
        if (seen <= 0) continue;
        g.globalAlpha = seen * (world.dark ? 0.34 : 0.6) * (0.4 + 0.6 * world.density);
        const long = s.long * (0.6 + 0.4 * seen);
        g.fillRect(((s.x + clock * 0.0016) % 1) * world.w - long / 2, s.y * world.h, long, 1.6);
      }
      g.globalAlpha = 1;
    },
    scale: 0.75,
  };
}
