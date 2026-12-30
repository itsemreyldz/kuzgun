import { downAt, FIELD, risers, scaleAt, type Ball, type Extra, type Scarf, type Seat, type Statue, type Track, type Yard } from './model';

type G = CanvasRenderingContext2D;
export interface Paper {
  w: number;
  h: number;
  dark: boolean;
}

/** Colours of the house. */
export const SCARF: Record<Scarf, string> = { porcelain: '#faf9f4', iris: '#bfcbff', lilac: '#e0d5fb', dawn: '#f5b693', shore: '#a8dccf' };
const NIGHT = '#121625';
const WOOD = '#6b4a35';

/** Where the foot of a statue is while it is being built, and when the page is a page again. */
export const footAt = (paper: Paper, y: number, building: boolean) => (building ? downAt(y) : 0.955 + 0.03 * y) * paper.h;

const round = (g: G, x: number, y: number, rx: number, ry = rx) => {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, 7);
};

export function ground(g: G, { w, h, dark }: Paper): void {
  const top = h * (1 - FIELD);
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w + 32; x += 32) g.lineTo(x, top + 10 + Math.sin(x * 0.0043) * 9 + Math.sin(x * 0.0117 + 2) * 4);
  g.lineTo(w, h);
  g.closePath();
  const fill = g.createLinearGradient(0, top, 0, h);
  fill.addColorStop(0, dark ? '#a9b8d4' : '#e9f0fa');
  fill.addColorStop(1, dark ? '#dbe4f3' : '#ffffff');
  g.fillStyle = fill;
  g.fill();
  if (dark) return;
  g.strokeStyle = 'rgba(112,134,168,.3)';
  g.lineWidth = 1;
  g.stroke();
}

/** First the lit edges of all of them, then their beds: pieces of one furrow, and two that cross, run into each other. */
function furrow(g: G, t: Track, { w, h, dark }: Paper, bed: boolean): void {
  const wide = Math.max(2, t.r * h * (t.kind === 'roll' ? 1.3 : 2));
  const trace = (dy: number) => {
    g.beginPath();
    for (let i = 0; i < t.points.length; i += 2) g.lineTo(t.points[i]! * w, downAt(t.points[i + 1]!) * h + dy);
    g.stroke();
  };
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = !bed ? '#fbfdff' : dark ? '#a3b1cc' : '#cddbed';
  g.lineWidth = bed ? wide * 0.9 : wide;
  trace(bed ? 0 : Math.min(2.5, wide * 0.2));
}

export function sphere(g: G, x: number, y: number, r: number, dark: boolean): void {
  const fill = g.createRadialGradient(x - r * 0.35, y - r * 0.42, r * 0.1, x, y, r * 1.05);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.55, dark ? '#e6edf8' : '#f3f7fd');
  fill.addColorStop(1, dark ? '#8ea2c4' : '#b3c4de');
  g.fillStyle = fill;
  round(g, x, y, r);
  g.fill();
}

const shade = (g: G, x: number, y: number, r: number) => {
  g.fillStyle = 'rgba(52,72,110,.22)';
  round(g, x, y, r * 1.12, r * 0.26);
  g.fill();
};

/** A small bird of its own: it is no emblem. */
function bird(g: G, x: number, y: number, s: number, hop: number): void {
  g.save();
  g.translate(x, y - hop);
  g.fillStyle = NIGHT;
  g.strokeStyle = 'rgba(191,203,255,.55)';
  g.lineWidth = Math.max(0.6, s * 0.06);
  g.beginPath();
  g.moveTo(-s * 1.5, -s * 0.15);
  g.quadraticCurveTo(-s * 0.9, -s * 1.05, 0, -s * 1.05);
  g.quadraticCurveTo(s * 0.1, -s * 1.75, s * 0.62, -s * 1.72);
  g.quadraticCurveTo(s * 0.98, -s * 1.66, s * 1.42, -s * 1.36);
  g.quadraticCurveTo(s * 1.02, -s * 1.28, s * 0.92, -s * 1.16);
  g.quadraticCurveTo(s * 0.86, -s * 0.24, 0, -s * 0.2);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = '#faf9f4';
  round(g, s * 0.68, -s * 1.42, s * 0.09);
  g.fill();
  g.strokeStyle = NIGHT;
  g.beginPath();
  g.moveTo(0, -s * 0.24);
  g.lineTo(0, 0);
  g.moveTo(s * 0.28, -s * 0.26);
  g.lineTo(s * 0.28, 0);
  g.stroke();
  g.restore();
}

/** Its three steps in the snow. */
function steps(g: G, x: number, y: number, s: number): void {
  g.strokeStyle = 'rgba(70,92,134,.6)';
  g.lineWidth = Math.max(0.8, s * 0.09);
  for (let i = 0; i < 3; i++) {
    const [fx, fy] = [x + i * s * 1.5, y + (i % 2) * s * 0.5];
    g.beginPath();
    for (const way of [-0.55, 0, 0.55]) {
      g.moveTo(fx, fy);
      g.lineTo(fx + Math.cos(way) * s * 0.6, fy + Math.sin(way) * s * 0.42);
    }
    g.stroke();
  }
}

export interface Pose {
  /** Where it looks, -1 to 1 each way. */
  look: { x: number; y: number };
  /** The bird is up in the air by this much, 0 to 1. */
  hop: number;
}

export function figure(g: G, s: Statue, x: number, foot: number, unit: number, dark: boolean, { look, hop }: Pose): void {
  const has = (e: Extra) => s.extras.includes(e);
  const r = s.balls.map((b) => b * unit);
  const at = risers(s.balls).map((up) => foot - up * unit);
  const top = r.length - 1;
  const [head, headY, chest, chestY] = [r[top]!, at[top]!, r[Math.max(0, top - 1)]!, at[Math.max(0, top - 1)]!];
  // The face turns a little: what is on it moves over the ball, the ball does not.
  const [fx, fy] = [x + look.x * head * 0.16, headY + look.y * head * 0.1];
  shade(g, x, foot, r[0]!);
  g.lineCap = g.lineJoin = 'round';
  if (has('arms')) {
    g.strokeStyle = WOOD;
    g.lineWidth = Math.max(1.4, chest * 0.09);
    for (const way of [-1, 1]) {
      const [ax, ay] = [x + way * chest * 0.86, chestY - chest * 0.12];
      const [bx, by] = [x + way * chest * 1.75, chestY - chest * 0.62];
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      g.moveTo(ax + (bx - ax) * 0.62, ay + (by - ay) * 0.62);
      g.lineTo(ax + (bx - ax) * 0.86, ay + (by - ay) * 0.62 - chest * 0.3);
      g.stroke();
    }
  }
  r.forEach((radius, i) => sphere(g, x, at[i]!, radius, dark));
  if (has('buttons')) {
    g.fillStyle = NIGHT;
    for (const down of [-0.2, 0.18, 0.54]) {
      round(g, x + look.x * chest * 0.05, chestY + chest * down, Math.max(1, chest * 0.07));
      g.fill();
    }
  }
  if (has('eyes')) {
    g.fillStyle = NIGHT;
    for (const way of [-1, 1]) {
      round(g, fx + way * head * 0.32, fy - head * 0.2, Math.max(1, head * 0.085));
      g.fill();
    }
    g.strokeStyle = NIGHT;
    g.lineWidth = Math.max(1, head * 0.06);
    g.beginPath();
    g.arc(fx, fy + head * 0.12, head * 0.36, 0.5, Math.PI - 0.5);
    g.stroke();
  }
  if (has('glasses')) {
    g.strokeStyle = '#394ba8';
    g.lineWidth = Math.max(1, head * 0.07);
    for (const way of [-1, 1]) {
      round(g, fx + way * head * 0.33, fy - head * 0.2, head * 0.23);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(fx - head * 0.1, fy - head * 0.22);
    g.lineTo(fx + head * 0.1, fy - head * 0.22);
    g.stroke();
  }
  if (has('nose')) {
    g.fillStyle = '#e5843f';
    g.beginPath();
    g.moveTo(fx, fy - head * 0.08);
    g.lineTo(fx + head * (0.62 + look.x * 0.2), fy + head * 0.06);
    g.lineTo(fx, fy + head * 0.12);
    g.closePath();
    g.fill();
  }
  if (has('scarf')) {
    const y = headY + head * 0.82;
    g.strokeStyle = SCARF[s.scarf];
    g.lineWidth = Math.max(3, head * 0.32);
    g.beginPath();
    g.moveTo(x - head * 0.68, y - head * 0.04);
    g.quadraticCurveTo(x, y + head * 0.3, x + head * 0.68, y - head * 0.04);
    g.moveTo(x + head * 0.4, y + head * 0.1);
    g.lineTo(x + head * 0.52, y + head * 0.85);
    g.stroke();
    // A line around it, or porcelain is lost on snow.
    g.strokeStyle = 'rgba(18,22,37,.28)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x - head * 0.7, y + head * 0.12);
    g.quadraticCurveTo(x, y + head * 0.46, x + head * 0.7, y + head * 0.12);
    g.stroke();
  }
  if (has('hat')) {
    const y = headY - head * 0.62;
    g.fillStyle = '#394ba8';
    g.beginPath();
    g.moveTo(x - head * 0.82, y);
    g.quadraticCurveTo(x - head * 0.7, y - head * 0.98, x, y - head * 0.98);
    g.quadraticCurveTo(x + head * 0.7, y - head * 0.98, x + head * 0.82, y);
    g.closePath();
    g.fill();
    g.strokeStyle = '#bfcbff';
    g.lineWidth = Math.max(3, head * 0.24);
    g.beginPath();
    g.moveTo(x - head * 0.74, y);
    g.quadraticCurveTo(x, y + head * 0.14, x + head * 0.74, y);
    g.stroke();
    sphere(g, x, y - head * 1.04, head * 0.2, dark);
  }
  if (has('feather')) {
    const [qx, qy] = [x - head * 0.5, headY - head * 0.72];
    g.fillStyle = NIGHT;
    g.beginPath();
    g.moveTo(qx, qy);
    g.quadraticCurveTo(qx - head * 0.75, qy - head * 0.4, qx - head * 0.62, qy - head * 1.15);
    g.quadraticCurveTo(qx - head * 0.05, qy - head * 0.72, qx, qy);
    g.fill();
    g.strokeStyle = '#bfcbff';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(qx, qy);
    g.quadraticCurveTo(qx - head * 0.34, qy - head * 0.5, qx - head * 0.58, qy - head * 1.05);
    g.stroke();
  }
  if (has('raven')) {
    const size = Math.max(4, chest * 0.24);
    const arm = has('arms');
    bird(g, x + (arm ? chest * 1.5 : chest * 1.9), arm ? chestY - chest * 0.5 : foot + size * 0.4, size, hop * size * 1.6);
    steps(g, x + r[0]! * 1.35, foot + size * 0.9, size);
  }
}

export const TARGETS = [0.16, 0.5, 0.84].map((x) => ({ x, y: 0.12 }));
export const TARGET = 0.045;

function target(g: G, x: number, y: number, r: number, dark: boolean): void {
  g.strokeStyle = WOOD;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x, y + r * 1.9);
  g.stroke();
  sphere(g, x, y, r, dark);
  g.strokeStyle = '#394ba8';
  g.lineWidth = Math.max(1.5, r * 0.1);
  for (const share of [0.68, 0.34]) {
    round(g, x, y, r * share);
    g.stroke();
  }
}
/** Middle of a target on the page, in px. */
export const targetAt = (i: number, { w, h }: Paper) => ({ x: TARGETS[i]!.x * w, y: downAt(TARGETS[i]!.y) * h - TARGET * h * 1.9 });

/** The place a held ball would take, dashed; and whether it would stay there. */
function ghost(g: G, seat: Seat, ball: Ball, { w, h }: Paper): void {
  const s = scaleAt(seat.y) * h;
  g.save();
  g.setLineDash([6, 5]);
  g.lineWidth = 2;
  g.strokeStyle = seat.heavy ? '#ad3044' : '#394ba8';
  round(g, seat.x * w, downAt(seat.y) * h - seat.up * s, ball.r * s);
  g.stroke();
  g.restore();
}

export function field(g: G, yard: Yard, paper: Paper, more: { targets: readonly boolean[] | null; hand: { id: number; x: number; down: number } | null; seat: Seat | null; chosen: number | null; pose: (s: Statue) => Pose; press: (id: number) => number }): void {
  const { w, h, dark } = paper;
  ground(g, paper);
  for (const bed of [false, true]) for (const t of yard.tracks) furrow(g, t, paper, bed);
  more.targets?.forEach((stands, i) => {
    const at = targetAt(i, paper);
    if (stands) target(g, at.x, at.y, TARGET * h, dark);
  });
  const mark = (x: number, foot: number, r: number) => {
    g.strokeStyle = '#394ba8';
    g.lineWidth = 2;
    round(g, x, foot, r * 1.28, r * 0.36);
    g.stroke();
  };
  // Far ones first.
  for (const o of [...yard.balls, ...yard.statues].sort((a, b) => a.y - b.y)) {
    const [x, foot, unit] = [o.x * w, downAt(o.y) * h, scaleAt(o.y) * h];
    if ('balls' in o) {
      if (o.id === more.chosen) mark(x, foot, o.balls[0]! * unit);
      // Just put together, it gives a little under the weight.
      const give = more.press(o.id);
      g.save();
      g.translate(x, foot);
      g.scale(1 + give * 0.05, 1 - give * 0.07);
      g.translate(-x, -foot);
      figure(g, o, x, foot, unit, dark, more.pose(o));
      g.restore();
    } else if (o.id !== more.hand?.id) {
      const r = o.r * unit;
      if (o.id === more.chosen) mark(x, foot, r);
      shade(g, x, foot, r);
      sphere(g, x, foot - r * 0.9, r, dark);
    }
  }
  const held = more.hand && yard.balls.find((b) => b.id === more.hand!.id);
  if (!held || !more.hand) return;
  if (more.seat) ghost(g, more.seat, held, paper);
  sphere(g, more.hand.x * w, more.hand.down * h, held.r * scaleAt(more.seat?.y ?? held.y) * h, dark);
}

/** Where its head is, for the snow that falls from the hat. */
export function crown(s: Statue, paper: Paper, building: boolean): { x: number; y: number; r: number } {
  const unit = scaleAt(s.y) * paper.h;
  const up = risers(s.balls).at(-1)!;
  return { x: s.x * paper.w, y: footAt(paper, s.y, building) - (up + s.balls.at(-1)! * 0.9) * unit, r: s.balls.at(-1)! * unit };
}
