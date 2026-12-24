// Putting a drawing on a canvas: the same code for the screen and for every export.

import { beziers, bounds, inOrder, linkEnds, middle, pointsOf, unit, type Box, type Doc, type Pt, type Shape } from './model';

export type Drawable = CanvasImageSource;
/** Side of a block of the blur, before it grows with the picture. */
const BLOCK = 14;
const FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
export const LINE = 1.35;
export const fontOf = (s: Shape) => `${s.kind === 'step' ? 600 : 400} ${s.size}px ${FONT}`;
/** Room between the edge of a balloon or note and its text. */
export const inset = (s: Shape) => (s.kind === 'text' ? 0 : s.size * 0.6);

const wrapped = new WeakMap<Shape, string[]>();
let ruler: CanvasRenderingContext2D | null | undefined;
const widthOf = (text: string, s: Shape) => {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return text.length * s.size * 0.55;
  ruler.font = fontOf(s);
  return ruler.measureText(text).width;
};

/** The text in lines that fit the box; a word longer than a line is cut. */
export function linesOf(s: Shape): string[] {
  const known = wrapped.get(s);
  if (known) return known;
  const room = Math.max(s.size, s.w - 2 * inset(s));
  const out: string[] = [];
  for (const paragraph of (s.text ?? '').split('\n')) {
    let line = '';
    for (let word of paragraph.split(/(?<= )/)) {
      if (line && widthOf((line + word).trimEnd(), s) > room) {
        out.push(line.trimEnd());
        line = '';
      }
      while (widthOf(word.trimEnd(), s) > room && [...word].length > 1) {
        const letters = [...word];
        let n = letters.length - 1;
        while (n > 1 && widthOf(letters.slice(0, n).join(''), s) > room) n--;
        out.push(letters.slice(0, n).join(''));
        word = letters.slice(n).join('');
      }
      line += word;
    }
    out.push(line.trimEnd());
  }
  wrapped.set(s, out);
  return out;
}

/** The box grown to hold its text. */
export function grown(s: Shape): Shape {
  const need = linesOf(s).length * s.size * LINE + 2 * inset(s);
  return s.kind === 'text' || need > s.h ? { ...s, h: need } : s;
}

/** The two short strokes at the end of an arrow. */
export function headOf(from: Pt, to: Pt, length: number): Pt[] {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  return [-1, 1].map((side) => [to[0] - length * Math.cos(angle + side * 0.5), to[1] - length * Math.sin(angle + side * 0.5)]);
}

export const roundness = (s: Shape) => Math.min(s.w, s.h) * (s.kind === 'sticky' ? 0.04 : s.kind === 'balloon' ? 0.16 : 0.2);

/** Where the tail of a balloon leaves its edge: two feet and the tip, in the balloon's own frame. */
export function tailOf(s: Shape): [Pt, Pt, Pt] | null {
  const tip = s.pts?.[0];
  if (!tip) return null;
  const [x, y] = [s.x + tip[0] * s.w, s.y + tip[1] * s.h];
  const [cx, cy] = middle(s);
  if (Math.abs(x - cx) < s.w / 2 && Math.abs(y - cy) < s.h / 2) return null;
  const half = Math.min(s.w, s.h) * 0.14;
  const long = Math.hypot(x - cx, y - cy);
  const [nx, ny] = [(-(y - cy) / long) * half, ((x - cx) / long) * half];
  return [[cx + nx, cy + ny], [cx - nx, cy - ny], [x, y]];
}

function trace(ctx: CanvasRenderingContext2D, points: Pt[], smooth: boolean) {
  ctx.beginPath();
  ctx.moveTo(points[0]![0], points[0]![1]);
  if (points.length === 1) ctx.lineTo(points[0]![0] + 0.01, points[0]![1]);
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i]!, points[i + 1]];
    if (smooth && q) ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    else ctx.lineTo(p[0], p[1]);
  }
}

function writing(ctx: CanvasRenderingContext2D, s: Shape, colour: string) {
  ctx.fillStyle = colour;
  ctx.font = fontOf(s);
  ctx.textBaseline = 'middle';
  const pad = inset(s);
  linesOf(s).forEach((line, i) => ctx.fillText(line, s.x + pad, s.y + pad + (i + 0.5) * s.size * LINE));
}

/** Black or white, whichever is read on `colour`. */
export function inkOn(colour: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255) as [number, number, number];
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.6 ? '#191a1d' : '#ffffff';
}

function shape(ctx: CanvasRenderingContext2D, doc: Doc, s: Shape, quiet: boolean) {
  ctx.globalAlpha = s.opacity;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.lineCap = s.cap;
  ctx.lineJoin = 'round';
  ctx.setLineDash(s.dash ? [s.width * 3, s.width * 2.2] : []);
  if (s.kind === 'marker') ctx.globalCompositeOperation = 'multiply';

  if (s.kind === 'pen' || s.kind === 'marker') {
    const points = pointsOf(s);
    if (!points.length) return;
    if (points.some((p) => p[2] !== undefined)) {
      ctx.lineCap = 'round';
      for (let i = 1; i < points.length; i++) {
        ctx.lineWidth = s.width * (0.35 + 1.3 * (points[i]![2] ?? 0.5));
        trace(ctx, [points[i - 1]!, points[i]!], false);
        ctx.stroke();
      }
      return;
    }
    trace(ctx, points, true);
    ctx.stroke();
    return;
  }
  if (s.kind === 'line' || s.kind === 'arrow' || s.kind === 'double' || s.kind === 'link') {
    const ends = s.kind === 'link' ? linkEnds(doc, s) : (pointsOf(s) as [Pt, Pt]);
    if (!ends || ends.length < 2) return;
    trace(ctx, ends, false);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    const heads: [Pt, Pt][] = s.kind === 'line' ? [] : s.kind === 'double' ? [[ends[0], ends[1]], [ends[1], ends[0]]] : [[ends[0], ends[1]]];
    for (const [from, to] of heads) {
      const [a, b] = headOf(from, to, s.width * 4.5);
      trace(ctx, [a!, to, b!], false);
      ctx.stroke();
    }
    return;
  }
  if (s.kind === 'curve' || s.kind === 'polygon') {
    const points = pointsOf(s);
    if (points.length < 2) return;
    if (s.kind === 'polygon') {
      trace(ctx, points, false);
      ctx.closePath();
    } else {
      ctx.beginPath();
      ctx.moveTo(points[0]![0], points[0]![1]);
      for (const [, c, d, b] of beziers(points)) ctx.bezierCurveTo(c[0], c[1], d[0], d[1], b[0], b[1]);
    }
    if (s.fill && s.kind === 'polygon') {
      ctx.fillStyle = s.fill;
      ctx.fill();
    }
    ctx.stroke();
    return;
  }

  // Everything else is a box in its own turned frame.
  const [cx, cy] = middle(s);
  ctx.translate(cx, cy);
  ctx.rotate(s.angle);
  ctx.translate(-cx, -cy);
  if (s.kind === 'text') {
    if (!quiet) writing(ctx, s, s.color);
    return;
  }
  ctx.beginPath();
  if (s.kind === 'ellipse' || s.kind === 'step') ctx.ellipse(cx, cy, s.w / 2, s.h / 2, 0, 0, Math.PI * 2);
  else if (s.kind === 'rect') ctx.rect(s.x, s.y, s.w, s.h);
  else ctx.roundRect(s.x, s.y, s.w, s.h, roundness(s));
  if (s.kind === 'step') {
    ctx.fillStyle = s.color;
    ctx.fill();
    ctx.fillStyle = inkOn(s.color);
    ctx.font = fontOf({ ...s, size: s.h * 0.55 });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(s.n ?? 1), cx, cy + s.h * 0.03);
    return;
  }
  const tail = s.kind === 'balloon' ? tailOf(s) : null;
  if (tail) {
    // Edge first, then the inside of both: the balloon and its tail are one outline.
    const outline = new Path2D();
    outline.roundRect(s.x, s.y, s.w, s.h, roundness(s));
    const foot = new Path2D();
    foot.moveTo(...(tail[0] as [number, number]));
    foot.lineTo(...(tail[2] as [number, number]));
    foot.lineTo(...(tail[1] as [number, number]));
    foot.closePath();
    ctx.lineWidth = s.width * 2;
    ctx.stroke(outline);
    ctx.stroke(foot);
    ctx.fillStyle = s.fill ?? '#ffffff';
    ctx.fill(outline);
    ctx.fill(foot);
  } else {
    if (s.fill) {
      if (s.kind === 'sticky') Object.assign(ctx, { shadowColor: 'rgba(0,0,0,0.28)', shadowBlur: s.size * 0.6, shadowOffsetY: s.size * 0.2 });
      ctx.fillStyle = s.fill;
      ctx.fill();
      ctx.shadowColor = 'transparent';
    }
    if (s.kind !== 'sticky' && s.width) ctx.stroke();
  }
  if (!quiet && s.text) writing(ctx, s, s.kind === 'balloon' ? inkOn(s.fill ?? '#ffffff') : s.color);
}

/** Decoration, not protection: blocks of the picture's own colours. */
function blur(ctx: CanvasRenderingContext2D, doc: Doc, s: Shape, picture: Drawable) {
  const base = doc.base!;
  const x = Math.max(s.x, base.x);
  const y = Math.max(s.y, base.y);
  const w = Math.min(s.x + s.w, base.x + base.w) - x;
  const h = Math.min(s.y + s.h, base.y + base.h) - y;
  if (w < 1 || h < 1) return;
  const small = document.createElement('canvas');
  const block = BLOCK * unit(doc);
  small.width = Math.max(1, Math.round(w / block));
  small.height = Math.max(1, Math.round(h / block));
  const inner = small.getContext('2d');
  if (!inner) return;
  const [kx, ky] = [small.width / w, small.height / h];
  inner.drawImage(picture, (base.x - x) * kx, (base.y - y) * ky, base.w * kx, base.h * ky);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, x, y, w, h);
}

export interface Look {
  picture: Drawable | null;
  /** The part of the page that is on screen; what lies elsewhere is not drawn. */
  seen?: Box;
  /** A shape whose text is being written elsewhere. */
  editing?: string | null;
  /** Only the picture and its blurs. */
  bare?: boolean;
}

/** Draw the page at 0,0 in page units; the caller has set the scale. */
export function paint(ctx: CanvasRenderingContext2D, doc: Doc, { picture, seen, editing, bare }: Look) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, doc.w, doc.h);
  ctx.clip();
  if (doc.back) {
    ctx.fillStyle = doc.back;
    ctx.fillRect(0, 0, doc.w, doc.h);
  }
  if (doc.base && picture) ctx.drawImage(picture, doc.base.x, doc.base.y, doc.base.w, doc.base.h);
  for (const s of inOrder(doc.shapes)) {
    if (s.hidden && s.kind !== 'redact') continue;
    if (bare && s.kind !== 'blur') continue;
    if (seen) {
      const b = bounds(doc, s);
      const room = s.width * 5 + s.size * 2 + (s.kind === 'balloon' ? Math.max(s.w, s.h) * 4 : 0);
      if (b.x > seen.x + seen.w + room || b.y > seen.y + seen.h + room || b.x + b.w < seen.x - room || b.y + b.h < seen.y - room) continue;
    }
    ctx.save();
    if (s.kind === 'redact') {
      // Whole pixels, outwards, so no sliver of a letter stays at an edge.
      const [x, y] = [Math.floor(s.x) - 1, Math.floor(s.y) - 1];
      ctx.fillStyle = '#000000';
      ctx.fillRect(x, y, Math.ceil(s.x + s.w) + 1 - x, Math.ceil(s.y + s.h) + 1 - y);
    } else if (s.kind === 'blur') {
      if (doc.base && picture) blur(ctx, doc, s, picture);
    } else shape(ctx, doc, s, s.id === editing);
    ctx.restore();
  }
  ctx.restore();
}

/** The page as a picture of its own: nothing of what it was made of is left in it. */
export function flat(doc: Doc, picture: Drawable | null, type: string, scale = 1, bare = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(doc.w * scale));
  canvas.height = Math.max(1, Math.round(doc.h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('drawing is not available');
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(canvas.width / doc.w, 0, 0, canvas.height / doc.h, 0, 0);
  paint(ctx, doc, { picture, bare });
  return canvas;
}
