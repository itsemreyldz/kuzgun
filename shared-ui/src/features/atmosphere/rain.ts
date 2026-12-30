import { between, budget, speedOf, sprite, type Effect, type World } from './world';

const STREAKS = 90;
const DROPS = 130;
/** A drop heavier than this begins to run. */
const HEAVY = 5.2;
/** How long a trace on misted glass takes to close, in seconds, and how many points of it there are at most. */
const CLOSES = 7;
const OPENED = 260;

export interface Drop {
  x: number;
  y: number;
  r: number;
  vy: number;
  /** Where it last left a small one behind. */
  left: number;
}

/** Rain outside, and drops on the glass that grow into each other, run down and are wiped by the pointer. */
export function rain(world: World): Effect & { drops: () => Drop[]; opened: () => number } {
  let streaks: { x: number; y: number; near: number }[] = [];
  let drops: Drop[] = [];
  let due = 0;
  let bead: HTMLCanvasElement | null = null;
  // In the game the glass is misted, and what a finger drew on it closes again.
  let mist: HTMLCanvasElement | null = null;
  let opened: { x: number; y: number; age: number }[] = [];

  const resize = () => {
    const want = budget(world, STREAKS);
    while (streaks.length < want) streaks.push({ x: between(world, 0, world.w), y: between(world, 0, world.h), near: world.random() });
    streaks.length = want;
    drops = drops.filter((d) => d.x < world.w && d.y < world.h);
  };
  resize();

  const merge = () => {
    drops.sort((a, b) => a.x - b.x);
    for (let i = 0; i < drops.length; i++) {
      const a = drops[i]!;
      for (let j = i + 1; a.r && j < drops.length && drops[j]!.x - a.x < 24; j++) {
        const b = drops[j]!;
        if (!b.r || Math.hypot(a.x - b.x, a.y - b.y) > (a.r + b.r) * 0.92) continue;
        const [big, small] = a.r >= b.r ? [a, b] : [b, a];
        // The water of both: areas add up.
        big.r = Math.min(9, Math.hypot(big.r, small.r));
        small.r = 0;
      }
    }
    drops = drops.filter((d) => d.r > 0 && d.y < world.h + 12);
  };

  return {
    warm: 14,
    count: () => streaks.length + drops.length,
    drops: () => drops,
    opened: () => opened.length,
    resize,
    recolour: () => (bead = mist = null),
    step(dt) {
      for (const s of streaks) {
        const fall = (620 + s.near * 520) * world.speed;
        s.y += fall * dt;
        s.x += world.wind * fall * 0.35 * dt;
        if (s.y > world.h + 30) Object.assign(s, { y: between(world, -90, -20), x: between(world, -world.w * 0.15, world.w * 1.15) });
      }
      due += dt * world.speed * (10 + 34 * world.density);
      const most = budget(world, DROPS);
      for (; due >= 1; due--) if (drops.length < most) drops.push({ x: between(world, 0, world.w), y: between(world, 0, world.h), r: between(world, 1.6, 4), vy: 0, left: 0 });
      const trail: Drop[] = [];
      for (const d of drops) {
        d.r = Math.min(9, d.r + 0.05 * dt);
        if (d.r > HEAVY) {
          d.vy = Math.min(210, d.vy + (d.r - HEAVY + 0.6) * 60 * dt);
          d.y += d.vy * dt;
          d.x += (Math.sin(d.y * 0.06) * 5 + world.wind * 14) * dt;
          if (d.y - d.left > 26 && drops.length + trail.length < most) {
            trail.push({ x: d.x, y: d.y - d.r * 1.6, r: 1.3, vy: 0, left: 0 });
            d.left = d.y;
            d.r -= 0.09;
          }
        } else d.vy = 0;
      }
      drops.push(...trail);
      const p = world.pointer;
      for (const o of opened) o.age += dt;
      opened = opened.filter((o) => o.age < CLOSES);
      if (world.play && p.inside && speedOf(p) > 8) {
        const last = opened.at(-1);
        if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 7) opened.push({ x: p.x, y: p.y, age: 0 });
        if (opened.length > OPENED) opened.shift();
      }
      if (world.touch && p.inside && speedOf(p) > 20) {
        // A finger over the glass: what it wiped gathers at its lower edge.
        let water = 0;
        for (const d of drops) {
          if (Math.hypot(d.x - p.x, d.y - p.y) > 20) continue;
          water += d.r * d.r;
          d.r = 0;
        }
        if (water > 3) drops.push({ x: p.x + between(world, -8, 8), y: p.y + 21, r: Math.min(7, Math.sqrt(water)), vy: 0, left: p.y });
      }
      merge();
    },
    clear() {
      drops = [];
      opened = [];
    },
    draw(g) {
      if (world.play) {
        // Small and soft: it is breath. The traces are cut out of it, and it is laid on in one piece.
        const [w, h] = [Math.max(1, Math.round(world.w / 4)), Math.max(1, Math.round(world.h / 4))];
        if (!mist || mist.width !== w || mist.height !== h) mist = sprite(w, h, () => {});
        const m = mist.getContext('2d');
        if (m) {
          m.globalCompositeOperation = 'source-over';
          m.clearRect(0, 0, w, h);
          m.fillStyle = world.dark ? 'rgba(150,170,204,.17)' : 'rgba(255,255,255,.42)';
          m.fillRect(0, 0, w, h);
          m.globalCompositeOperation = 'destination-out';
          for (const o of opened) {
            m.globalAlpha = 1 - (o.age / CLOSES) ** 2;
            m.beginPath();
            m.arc(o.x / 4, o.y / 4, 4.2, 0, 7);
            m.fill();
          }
          m.globalAlpha = 1;
          g.imageSmoothingQuality = 'high';
          g.drawImage(mist, 0, 0, world.w, world.h);
        }
      }
      g.strokeStyle = world.dark ? 'rgba(196,214,240,.3)' : 'rgba(74,112,158,.36)';
      g.lineWidth = 1.1;
      g.lineCap = 'round';
      g.beginPath();
      for (const s of streaks) {
        const long = 9 + s.near * 13;
        g.moveTo(s.x, s.y);
        g.lineTo(s.x - world.wind * long * 0.35, s.y - long);
      }
      g.stroke();
      bead ??= sprite(20, 20, (b) => {
        // Water turns the picture upside down: darker above, light gathered below.
        const body = b.createLinearGradient(0, 1, 0, 19);
        body.addColorStop(0, world.dark ? 'rgba(12,20,36,.42)' : 'rgba(64,104,150,.34)');
        body.addColorStop(0.55, world.dark ? 'rgba(120,146,184,.26)' : 'rgba(150,186,214,.2)');
        body.addColorStop(1, world.dark ? 'rgba(214,228,250,.55)' : 'rgba(255,255,255,.95)');
        b.fillStyle = body;
        b.beginPath();
        b.arc(10, 10, 8.6, 0, 7);
        b.fill();
        const spark = b.createRadialGradient(7.4, 6.6, 0, 7.4, 6.6, 3.2);
        spark.addColorStop(0, 'rgba(255,255,255,.95)');
        spark.addColorStop(1, 'rgba(255,255,255,0)');
        b.fillStyle = spark;
        b.fillRect(0, 0, 20, 20);
      });
      g.imageSmoothingQuality = 'high';
      for (const d of drops) {
        const long = 1 + Math.min(0.7, d.vy / 260);
        g.drawImage(bead, d.x - d.r, d.y - d.r * long, d.r * 2, d.r * 2 * long);
      }
    },
  };
}
