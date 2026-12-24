// A drawing: what it is made of and where its parts lie. Pure, and never changed in place.

export type Kind =
  | 'pen' | 'marker' | 'line' | 'arrow' | 'double' | 'rect' | 'round' | 'ellipse' | 'polygon' | 'curve' | 'link'
  | 'text' | 'balloon' | 'step' | 'sticky' | 'blur' | 'redact';
export type Tool = 'select' | 'pan' | 'eraser' | 'crop' | Kind;
/** A point, and how hard the pen was pressed there (0..1) where the device can tell. */
export type Pt = [number, number, number?];
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Style {
  color: string;
  fill: string | null;
  width: number;
  dash: boolean;
  cap: 'round' | 'butt';
  opacity: number;
  /** Height of the letters. */
  size: number;
}

export interface Shape extends Box, Style {
  id: string;
  kind: Kind;
  /** Turn around the middle of the box, in radians. */
  angle: number;
  /** Points as fractions of the box; a balloon's one point is the tip of its tail. */
  pts?: Pt[];
  text?: string;
  /** Number of a step. */
  n?: number;
  /** The shapes a connecting line joins. */
  from?: string;
  to?: string;
  group?: string;
  hidden?: boolean;
  locked?: boolean;
}

export interface Picture extends Box {
  /** A `data:` address of a PNG, JPEG or WebP; never anything from the network. */
  src: string;
}

export interface Doc {
  v: 1;
  w: number;
  h: number;
  back: string | null;
  base: Picture | null;
  shapes: Shape[];
}

export const MAX_SIDE = 16_384;
export const MAX_PIXELS = 100_000_000;
export const MAX_SHAPES = 5_000;
export const MAX_POINTS = 200_000;
export const SWATCHES = ['#e5484d', '#f5a524', '#ffd60a', '#30a46c', '#3e63dd', '#8e4ec6', '#191a1d', '#ffffff'];
export const PAPER = '#ffe58a';

const LINES: Kind[] = ['line', 'arrow', 'double'];
export const isLine = (k: Kind) => LINES.includes(k);
/** Made of points rather than of a box. */
export const isPath = (k: Kind) => isLine(k) || k === 'pen' || k === 'marker' || k === 'polygon' || k === 'curve';
export const hasText = (k: Kind) => k === 'text' || k === 'balloon' || k === 'sticky';
export const isUpright = (k: Kind) => k === 'redact' || k === 'blur' || k === 'link';

let last = 0;
export const newId = () => `s${Date.now().toString(36)}${(last++).toString(36)}`;

export const newDoc = (w: number, h: number, back: string | null = '#ffffff'): Doc => ({ v: 1, w, h, back, base: null, shapes: [] });
export const picturedDoc = (src: string, w: number, h: number): Doc => ({ ...newDoc(w, h, null), base: { src, x: 0, y: 0, w, h } });

/** Lines and letters of a large picture start larger, so that they are seen. */
export const unit = (doc: Doc) => Math.min(4, Math.max(0.75, Math.sqrt(doc.w * doc.h) / 1000));
export const firstStyle = (doc: Doc): Style => ({ color: SWATCHES[0]!, fill: null, width: Math.round(4 * unit(doc)), dash: false, cap: 'round', opacity: 1, size: Math.round(20 * unit(doc)) });

export const middle = (b: Box): Pt => [b.x + b.w / 2, b.y + b.h / 2];
export const turned = ([x, y]: Pt, [cx, cy]: Pt, angle: number): Pt => {
  if (!angle) return [x, y];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};

export function around(points: Pt[]): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return points.length ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
}

/** The points of a shape where they are drawn. */
export const pointsOf = (s: Shape): Pt[] =>
  (s.pts ?? []).map(([u, v, p]) => {
    const [x, y] = turned([s.x + u * s.w, s.y + v * s.h], middle(s), s.angle);
    return p === undefined ? [x, y] : [x, y, p];
  });

/** The same shape through other points. */
export function through(s: Shape, points: Pt[]): Shape {
  const b = around(points);
  return { ...s, ...b, angle: 0, pts: points.map(([x, y, p]) => [(x - b.x) / (b.w || 1), (y - b.y) / (b.h || 1), ...(p === undefined ? [] : [p])] as Pt) };
}

export const corners = (s: Shape): Pt[] =>
  ([[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]] as Pt[]).map((p) => turned(p, middle(s), s.angle));

const alive = (s: Shape | undefined): s is Shape => !!s && !s.hidden;

/** Where a connecting line leaves one shape and meets the other. */
export function linkEnds(doc: Doc, s: Shape): [Pt, Pt] | null {
  const from = doc.shapes.find((o) => o.id === s.from);
  const to = doc.shapes.find((o) => o.id === s.to);
  if (!alive(from) || !alive(to)) return null;
  const [a, b] = [bounds(doc, from), bounds(doc, to)];
  const edge = (box: Box, towards: Pt): Pt => {
    const [cx, cy] = middle(box);
    const [dx, dy] = [towards[0] - cx, towards[1] - cy];
    const t = Math.min(dx ? box.w / 2 / Math.abs(dx) : Infinity, dy ? box.h / 2 / Math.abs(dy) : Infinity, 1);
    return [cx + dx * t, cy + dy * t];
  };
  return [edge(a, middle(b)), edge(b, middle(a))];
}

/** The upright box around a shape. */
export function bounds(doc: Doc, s: Shape): Box {
  if (s.kind === 'link') return around(linkEnds(doc, s) ?? []);
  if (s.kind === 'curve') return around(sampled(s));
  return around(isPath(s.kind) ? pointsOf(s) : corners(s));
}

export const boundsAll = (doc: Doc, shapes: Shape[]): Box =>
  around(shapes.flatMap((s) => { const b = bounds(doc, s); return [[b.x, b.y], [b.x + b.w, b.y + b.h]] as Pt[]; }));

/** A smooth way through the points, as Bézier pieces: start, two handles, end. */
export function beziers(p: Pt[]): [Pt, Pt, Pt, Pt][] {
  return p.slice(0, -1).map((a, i) => {
    const [before, b, after] = [p[i - 1] ?? a, p[i + 1]!, p[i + 2] ?? p[i + 1]!];
    return [a, [a[0] + (b[0] - before[0]) / 6, a[1] + (b[1] - before[1]) / 6], [b[0] - (after[0] - a[0]) / 6, b[1] - (after[1] - a[1]) / 6], b];
  });
}

function sampled(s: Shape): Pt[] {
  const points = pointsOf(s);
  const out: Pt[] = points.slice(0, 1);
  for (const [a, c, d, b] of beziers(points)) {
    for (let i = 1; i <= 12; i++) {
      const [t, u] = [i / 12, 1 - i / 12];
      out.push([0, 1].map((k) => u * u * u * a[k]! + 3 * u * u * t * c[k]! + 3 * u * t * t * d[k]! + t * t * t * b[k]!) as Pt);
    }
  }
  return out;
}

function toSegment([x, y]: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}

const inside = ([x, y]: Pt, b: Box, by = 0) => x >= b.x - by && x <= b.x + b.w + by && y >= b.y - by && y <= b.y + b.h + by;

function within([x, y]: Pt, ring: Pt[]): boolean {
  let odd = false;
  ring.forEach((a, i) => {
    const b = ring[(i || ring.length) - 1]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
  });
  return odd;
}

/** Whether the pointer touches the shape, `slack` away at most. */
export function touches(doc: Doc, s: Shape, p: Pt, slack: number): boolean {
  if (s.hidden) return false;
  const reach = slack + s.width / 2;
  if (isPath(s.kind) || s.kind === 'link') {
    const line = s.kind === 'link' ? linkEnds(doc, s) ?? [] : s.kind === 'curve' ? sampled(s) : pointsOf(s);
    if (line.length === 1) return Math.hypot(p[0] - line[0]![0], p[1] - line[0]![1]) <= reach;
    const closed = s.kind === 'polygon' ? [...line, line[0]!] : line;
    return closed.some((b, i) => i > 0 && toSegment(p, closed[i - 1]!, b) <= reach) || (s.kind === 'polygon' && !!s.fill && within(p, line));
  }
  const here = turned(p, middle(s), -s.angle);
  if (!inside(here, s, reach)) return false;
  if (s.fill || !['rect', 'round', 'ellipse'].includes(s.kind)) return true;
  if (s.kind === 'ellipse') {
    const [cx, cy] = middle(s);
    const r = Math.hypot((here[0] - cx) / (s.w / 2 || 1), (here[1] - cy) / (s.h / 2 || 1));
    return (Math.abs(r - 1) * Math.min(s.w, s.h)) / 2 <= reach;
  }
  return !inside(here, s, -reach);
}

/** What is drawn last: blurs lie on the picture, redactions over everything. */
const LAYER = (k: Kind) => (k === 'blur' ? 0 : k === 'redact' ? 2 : 1);
export const inOrder = (shapes: Shape[]) => [...shapes].sort((a, b) => LAYER(a.kind) - LAYER(b.kind));

export const topmost = (doc: Doc, p: Pt, slack: number, any = false): Shape | undefined =>
  inOrder(doc.shapes).reverse().find((s) => (any || !s.locked) && touches(doc, s, p, slack));

export const isRedacted = (doc: Doc) => doc.shapes.some((s) => s.kind === 'redact');

/** Where a drag ends while Shift is held: lines in steps of 15 degrees, boxes as wide as high. */
export function held(kind: Kind, a: Pt, z: Pt): Pt {
  const [dx, dy] = [z[0] - a[0], z[1] - a[1]];
  if (isLine(kind)) {
    const step = Math.PI / 12;
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    const long = Math.hypot(dx, dy);
    return [a[0] + long * Math.cos(angle), a[1] + long * Math.sin(angle)];
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return [a[0] + (dx < 0 ? -side : side), a[1] + (dy < 0 ? -side : side)];
}

/** The shape a stroke or drag of a tool makes, or nothing for a mere click where a drag is meant. */
export function made(doc: Doc, kind: Kind, path: Pt[], style: Style): Shape | null {
  const [a, z] = [path[0]!, path.at(-1)!];
  const base: Shape = { ...style, id: newId(), kind, x: a[0], y: a[1], w: 0, h: 0, angle: 0 };
  if (kind === 'marker') Object.assign(base, { width: style.width * 5, opacity: Math.min(style.opacity, 0.4), cap: 'butt' });
  if (kind === 'pen' || kind === 'marker') return through(base, path);
  if (kind === 'polygon' || kind === 'curve') return path.length > (kind === 'polygon' ? 2 : 1) ? through(base, path) : null;
  const u = unit(doc);
  const still = Math.hypot(z[0] - a[0], z[1] - a[1]) < 4;
  if (isLine(kind)) {
    return still ? null : through(base, [a, z]);
  }
  const box = around([a, z]);
  if (kind === 'step') {
    const side = still ? style.size * 1.8 : Math.max(box.w, box.h);
    const n = Math.max(0, ...doc.shapes.map((s) => (s.kind === 'step' ? s.n ?? 0 : 0))) + 1;
    return { ...base, x: still ? a[0] - side / 2 : box.x, y: still ? a[1] - side / 2 : box.y, w: side, h: side, n };
  }
  if (hasText(kind)) {
    const size = still ? { w: (kind === 'text' ? 220 : 200) * u, h: kind === 'text' ? style.size * 1.35 : 110 * u } : box;
    const own = kind === 'sticky' ? { color: SWATCHES[6]!, fill: PAPER } : kind === 'balloon' ? { fill: style.fill ?? '#ffffff', pts: [[0.2, 1.4]] as Pt[] } : { fill: null };
    return { ...base, ...(still ? {} : { x: box.x, y: box.y }), w: size.w, h: size.h, text: '', ...own };
  }
  if (box.w < 3 || box.h < 3) return null;
  const plain = kind === 'redact' ? { color: '#000000', fill: '#000000', opacity: 1, width: 0 } : kind === 'blur' ? { fill: null, opacity: 1, width: 0 } : {};
  return { ...base, ...box, ...plain };
}
