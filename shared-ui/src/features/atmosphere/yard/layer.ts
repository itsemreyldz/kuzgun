import { useScene } from '../scene';
import type { Layer } from '../show';
import { between, type World } from '../world';
import { crown, field, figure, footAt, TARGET, targetAt, TARGETS, type Pose } from './draw';
import { scaleAt, seat, type Statue } from './model';
import { useYard } from './state';

const MOST = 60;
/** Seconds a thrown ball flies, a hit target needs to stand again, a statue gives under a new ball, and between two falls of fresh snow. */
const FLIGHT = 0.5;
const STANDS = 2.4;
const GIVE = 0.35;
const FRESH = 2;

interface Crumb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

/** What was built, on the canvas of the snow and in its one loop. */
export function yardLayer(world: World, redraw: () => void): Layer & { crumbs: () => number; standing: () => boolean[] } {
  let crumbs: Crumb[] = [];
  let down = TARGETS.map(() => 0);
  let flying: { x: number; y: number; fromX: number; fromY: number; age: number; target: number } | null = null;
  let look = { x: 0, y: 0 };
  let hop = 0;
  let owed = 0;
  let given: { id: number; left: number } | null = null;

  const burst = (x: number, y: number, n: number, force: number) => {
    for (let i = 0; i < n && crumbs.length < MOST; i++) crumbs.push({ x: x + between(world, -8, 8), y, vx: between(world, -force, force), vy: between(world, -force, 0), r: between(world, 1, 2.8) });
  };
  const land = () => {
    if (!flying) return;
    burst(flying.x, flying.y, 22, 130);
    down[flying.target] = STANDS;
    flying = null;
  };

  const ends = useYard.subscribe((now, before) => {
    if (now.thrown && now.thrown !== before.thrown) {
      const [x, y] = [now.thrown.x * world.w, now.thrown.down * world.h];
      // Only a target can be hit: it is made of snow, and nothing else on the page is.
      const target = TARGETS.findIndex((_, i) => !down[i] && Math.hypot(targetAt(i, world).x - x, targetAt(i, world).y - y) < TARGET * world.h * 1.3);
      if (target >= 0) flying = { ...targetAt(target, world), fromX: world.w / 2, fromY: world.h * 1.02, age: 0, target };
    }
    if (now.touched && now.touched !== before.touched) {
      const statue = now.yard.statues.find((s) => s.id === now.touched!.id);
      if (statue) {
        const c = crown(statue, world, true);
        burst(c.x, c.y, 14, 34);
        if (statue.extras.includes('raven')) hop = 1;
      }
    }
    const grown = now.yard.statues.find((s) => s.balls.length > (before.yard.statues.find((b) => b.id === s.id)?.balls.length ?? 0));
    if (grown && now.yard !== before.yard) given = { id: grown.id, left: GIVE };
    redraw();
  });
  const also = useScene.subscribe((now, before) => {
    if (now.building === before.building) return;
    down = TARGETS.map(() => 0);
    flying = null;
    redraw();
  });

  return {
    crumbs: () => crumbs.length,
    standing: () => down.map((left) => !left),
    step(dt) {
      const p = world.pointer;
      const to = world.touch && p.inside ? { x: Math.max(-1, Math.min(1, (p.x / world.w - 0.5) * 2)), y: Math.max(-1, Math.min(1, (p.y / world.h - 0.6) * 2)) } : { x: 0, y: 0 };
      const ease = Math.min(1, dt * 3);
      look = { x: look.x + (to.x - look.x) * ease, y: look.y + (to.y - look.y) * ease };
      hop = Math.max(0, hop - dt * 1.8);
      if (given && (given.left -= dt) <= 0) given = null;
      down = down.map((left) => Math.max(0, left - dt));
      if (flying && (flying.age += dt) >= FLIGHT) land();
      crumbs = crumbs.filter((c) => {
        c.vy += 420 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        return c.y < world.h;
      });
      if (!useScene.getState().building || (owed += dt) < FRESH) return;
      useYard.getState().snowed(owed * 0.012 * (0.3 + world.density));
      owed = 0;
    },
    draw(g) {
      const { yard, hand, chosen, tool } = useYard.getState();
      const { building } = useScene.getState();
      const pose = (s: Statue): Pose => ({ look, hop: s.extras.includes('raven') ? Math.sin(hop * Math.PI) : 0 });
      const press = (id: number) => (given?.id === id ? Math.sin((given.left / GIVE) * Math.PI) : 0);
      if (building) field(g, yard, world, { targets: tool === 'throw' ? down.map((left) => !left) : null, hand, seat: hand && seat(yard, hand.id, hand.x, hand.down, world.w / world.h), chosen, pose, press });
      else for (const s of [...yard.statues].sort((a, b) => a.y - b.y)) figure(g, s, s.x * world.w, footAt(world, s.y, false), scaleAt(s.y) * world.h, world.dark, pose(s));
      g.fillStyle = world.dark ? '#f2f6fd' : '#dfe8f5';
      for (const c of crumbs) {
        g.beginPath();
        g.arc(c.x, c.y, c.r, 0, 7);
        g.fill();
      }
      if (!flying) return;
      const way = Math.min(1, flying.age / FLIGHT);
      g.beginPath();
      g.arc(flying.fromX + (flying.x - flying.fromX) * way, flying.fromY + (flying.y - flying.fromY) * way - Math.sin(way * Math.PI) * world.h * 0.12, 13 - way * 5, 0, 7);
      g.fill();
    },
    end() {
      ends();
      also();
    },
  };
}
