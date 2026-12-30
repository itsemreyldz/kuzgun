import { between, budget, speedOf, sprite, type Effect, type World } from './world';

interface Leaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  turn: number;
  spin: number;
  flip: number;
  kind: number;
}
interface Kind {
  most: number;
  size: readonly [number, number];
  fall: number;
  spin: number;
  light: readonly string[];
  dark: readonly string[];
  /** What a click on the empty page does in the game: leaves whirl around it, petals rise on a breeze. */
  play: 'whirl' | 'rise';
  /** Its outline in a 40 × 40 box, stalk down. */
  shape: (g: CanvasRenderingContext2D) => void;
}

const PLAY = 1.5;

const leaf: Kind = {
  play: 'whirl',
  most: 40,
  size: [13, 27],
  fall: 38,
  spin: 1.5,
  light: ['#B4531C', '#C97A1E', '#9A3A1C', '#B8901F'],
  dark: ['#C9642A', '#D9903A', '#A9472A', '#C7A243'],
  shape(g) {
    g.moveTo(20, 38);
    g.bezierCurveTo(4, 30, 3, 14, 20, 2);
    g.bezierCurveTo(37, 14, 36, 30, 20, 38);
  },
};
const petal: Kind = {
  play: 'rise',
  most: 54,
  size: [8, 16],
  fall: 27,
  spin: 0.9,
  light: ['#E68FA8', '#EFA9BC', '#DB7C99'],
  dark: ['#F2B8C8', '#E99DB3', '#F7CCD8'],
  shape(g) {
    g.moveTo(20, 37);
    g.bezierCurveTo(2, 28, 4, 8, 16, 4);
    g.lineTo(20, 9);
    g.lineTo(24, 4);
    g.bezierCurveTo(36, 8, 38, 28, 20, 37);
  },
};

function drift(world: World, kind: Kind): Effect & { leaves: () => Leaf[] } {
  let leaves: Leaf[] = [];
  let clock = 0;
  let game: { x: number; y: number; left: number } | null = null;
  let stamps: HTMLCanvasElement[] | null = null;
  const fresh = (anywhere: boolean): Leaf => ({
    x: between(world, -60, world.w + 60),
    y: anywhere ? between(world, 0, world.h) : between(world, -90, -30),
    vx: 0,
    vy: kind.fall,
    size: between(world, ...kind.size),
    turn: world.random() * 6.28,
    spin: between(world, -kind.spin, kind.spin),
    flip: world.random() * 6.28,
    kind: Math.floor(world.random() * kind.light.length),
  });
  const resize = () => {
    const want = budget(world, kind.most);
    while (leaves.length < want) leaves.push(fresh(true));
    leaves.length = want;
  };
  resize();

  return {
    warm: 4,
    count: () => leaves.length,
    leaves: () => leaves,
    resize,
    recolour: () => (stamps = null),
    press(x, y) {
      if (world.play) game = { x, y, left: PLAY };
    },
    step(dt) {
      clock += dt;
      if (game && (game.left -= dt) <= 0) game = null;
      const p = world.pointer;
      const speed = speedOf(p);
      const gust = world.wind * 110 + Math.sin(clock * 0.37) * 16;
      for (const l of leaves) {
        const heavy = l.size / kind.size[1];
        // It falls as a leaf does: from side to side, slower while it lies flat.
        const flat = Math.abs(Math.cos(l.flip));
        const to = { x: gust + Math.sin(l.flip) * 34, y: kind.fall * (0.6 + heavy * 0.7) * (1.35 - flat * 0.6) };
        const settle = Math.min(1, dt * 1.7);
        l.vx += (to.x - l.vx) * settle;
        l.vy += (to.y - l.vy) * settle;
        if (world.touch && p.inside && speed > 40) {
          const dx = l.x - p.x;
          const dy = l.y - p.y;
          const near = 1 - Math.hypot(dx, dy) / 120;
          if (near > 0) {
            const push = near * Math.min(speed, 1400) * dt * 5;
            const away = Math.hypot(dx, dy) || 1;
            l.vx += (p.vx / speed + (dx / away) * 0.6) * push;
            l.vy += (p.vy / speed + (dy / away) * 0.6) * push;
            l.spin = Math.max(-6, Math.min(6, l.spin + (dx * p.vy - dy * p.vx) * 0.00002));
          }
        }
        if (game) {
          const dx = l.x - game.x;
          const dy = l.y - game.y;
          const far = Math.hypot(dx, dy) || 1;
          const pull = Math.max(0, 1 - far / 340) * (game.left / PLAY) * dt;
          if (kind.play === 'whirl') {
            // Round and a little inwards, so that they gather before they scatter.
            l.vx += (-dy / far - (dx / far) * 0.45) * pull * 1500;
            l.vy += (dx / far - (dy / far) * 0.45) * pull * 1500;
          } else l.vy -= pull * 1250;
          l.spin += pull * 9;
        }
        l.spin += (Math.sign(l.spin || 1) * kind.spin * 0.5 - l.spin) * dt * 0.5;
        l.x += l.vx * world.speed * dt;
        l.y += l.vy * world.speed * dt;
        l.turn += l.spin * world.speed * dt;
        l.flip += (0.8 + Math.abs(l.vx) * 0.006) * world.speed * dt;
        if (l.y > world.h + 40 || l.y < -140) Object.assign(l, fresh(false));
        else if (l.x < -80) l.x = world.w + 60;
        else if (l.x > world.w + 80) l.x = -60;
      }
    },
    draw(g) {
      stamps ??= (world.dark ? kind.dark : kind.light).map((colour) =>
        sprite(80, 80, (s) => {
          s.scale(2, 2);
          s.beginPath();
          kind.shape(s);
          s.fillStyle = colour;
          s.fill();
          s.strokeStyle = 'rgba(0,0,0,.16)';
          s.lineWidth = 1;
          s.beginPath();
          s.moveTo(20, 36);
          s.lineTo(20, 11);
          s.stroke();
        }),
      );
      for (const l of leaves) {
        const c = Math.cos(l.turn);
        const s = Math.sin(l.turn);
        const flat = Math.cos(l.flip) * 0.8 + (Math.cos(l.flip) < 0 ? -0.2 : 0.2);
        g.save();
        g.transform(c * flat, s * flat, -s, c, l.x, l.y);
        g.globalAlpha = 0.6 + (l.size / kind.size[1]) * 0.35;
        g.drawImage(stamps[l.kind]!, -l.size / 2, -l.size / 2, l.size, l.size);
        g.restore();
      }
    },
  };
}

export const autumn = (world: World) => drift(world, leaf);
export const sakura = (world: World) => drift(world, petal);
