// Moving, sizing, turning and ordering the parts of a drawing. Pure.

import { bounds, boundsAll, isPath, isUpright, middle, newId, pointsOf, through, turned, type Box, type Doc, type Pt, type Shape } from './model';

const each = (doc: Doc, ids: string[], change: (s: Shape) => Shape): Doc => ({ ...doc, shapes: doc.shapes.map((s) => (ids.includes(s.id) ? change(s) : s)) });

/** The chosen shapes and the rest of their groups; locked ones only when asked for by name. */
export function wholeGroups(doc: Doc, ids: string[]): string[] {
  const groups = new Set(doc.shapes.filter((s) => ids.includes(s.id) && s.group).map((s) => s.group));
  return doc.shapes.filter((s) => ids.includes(s.id) || (s.group && groups.has(s.group) && !s.locked)).map((s) => s.id);
}

export const free = (doc: Doc, ids: string[]) => doc.shapes.filter((s) => ids.includes(s.id) && !s.locked).map((s) => s.id);
export const patch = (doc: Doc, ids: string[], p: Partial<Shape>) => each(doc, ids, (s) => ({ ...s, ...p }));
export const move = (doc: Doc, ids: string[], dx: number, dy: number) => each(doc, free(doc, ids), (s) => ({ ...s, x: s.x + dx, y: s.y + dy }));

export function remove(doc: Doc, ids: string[]): Doc {
  const gone = new Set(free(doc, ids));
  // A connecting line goes with either of its ends.
  return { ...doc, shapes: doc.shapes.filter((s) => !gone.has(s.id) && !(s.kind === 'link' && (gone.has(s.from!) || gone.has(s.to!)))) };
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const LEAST = 4;

/** One shape with an edge or corner pulled to `to`; the opposite one stays where it is. */
export function resized(s: Shape, handle: Handle, to: Pt, keep: boolean): Shape {
  const c = middle(s);
  const [px, py] = turned(to, c, -s.angle);
  let [x0, y0, x1, y1] = [s.x, s.y, s.x + s.w, s.y + s.h];
  if (handle.includes('w')) x0 = Math.min(px, x1 - LEAST);
  if (handle.includes('e')) x1 = Math.max(px, x0 + LEAST);
  if (handle.includes('n')) y0 = Math.min(py, y1 - LEAST);
  if (handle.includes('s')) y1 = Math.max(py, y0 + LEAST);
  if (keep && handle.length === 2 && s.w && s.h) {
    const k = Math.max((x1 - x0) / s.w, (y1 - y0) / s.h);
    if (handle.includes('w')) x0 = x1 - s.w * k;
    else x1 = x0 + s.w * k;
    if (handle.includes('n')) y0 = y1 - s.h * k;
    else y1 = y0 + s.h * k;
  }
  const [w, h] = [x1 - x0, y1 - y0];
  const [mx, my] = turned([x0 + w / 2, y0 + h / 2], c, s.angle);
  return { ...s, x: mx - w / 2, y: my - h / 2, w, h };
}

/** Several shapes made larger or smaller together, from a corner that stays. */
export function scaled(doc: Doc, ids: string[], from: Pt, k: number): Doc {
  return each(doc, free(doc, ids), (s) => ({ ...s, x: from[0] + (s.x - from[0]) * k, y: from[1] + (s.y - from[1]) * k, w: s.w * k, h: s.h * k, width: s.width * k, size: s.size * k }));
}

export function rotated(doc: Doc, ids: string[], by: number): Doc {
  const chosen = doc.shapes.filter((s) => ids.includes(s.id));
  const about = chosen.length === 1 ? middle(chosen[0]!) : middle(boundsAll(doc, chosen));
  return each(doc, free(doc, ids), (s) => {
    const [cx, cy] = turned(middle(s), about, by);
    return { ...s, x: cx - s.w / 2, y: cy - s.h / 2, angle: isUpright(s.kind) ? 0 : wrap(s.angle + by) };
  });
}
export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function pointMoved(s: Shape, i: number, to: Pt): Shape {
  if (!isPath(s.kind)) {
    // The tail of a balloon lies outside its box.
    const [x, y] = turned(to, middle(s), -s.angle);
    return { ...s, pts: [[(x - s.x) / (s.w || 1), (y - s.y) / (s.h || 1)]] };
  }
  return through(s, pointsOf(s).map((p, j) => (i === j ? [to[0], to[1]] : p)));
}

export type Side = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** A group is lined up as one thing. */
function pieces(doc: Doc, ids: string[]): { ids: string[]; box: Box }[] {
  const seen = new Map<string, Shape[]>();
  for (const s of doc.shapes) if (ids.includes(s.id) && s.kind !== 'link') seen.set(s.group ?? s.id, [...(seen.get(s.group ?? s.id) ?? []), s]);
  return [...seen.values()].map((shapes) => ({ ids: shapes.map((s) => s.id), box: boundsAll(doc, shapes) }));
}

/** Line up with each other; a single piece lines up with the page. */
export function align(doc: Doc, ids: string[], side: Side): Doc {
  const all = pieces(doc, ids);
  const to = all.length > 1 ? boundsAll(doc, doc.shapes.filter((s) => ids.includes(s.id))) : { x: 0, y: 0, w: doc.w, h: doc.h };
  return all.reduce((d, { ids: some, box }) => {
    const dx = side === 'left' ? to.x - box.x : side === 'right' ? to.x + to.w - box.x - box.w : side === 'center' ? to.x + to.w / 2 - box.x - box.w / 2 : 0;
    const dy = side === 'top' ? to.y - box.y : side === 'bottom' ? to.y + to.h - box.y - box.h : side === 'middle' ? to.y + to.h / 2 - box.y - box.h / 2 : 0;
    return move(d, some, dx, dy);
  }, doc);
}

/** The same room between each piece and the next. */
export function distribute(doc: Doc, ids: string[], across: boolean): Doc {
  const [at, long] = across ? (['x', 'w'] as const) : (['y', 'h'] as const);
  const all = pieces(doc, ids).sort((a, b) => a.box[at] - b.box[at]);
  if (all.length < 3) return doc;
  const end = Math.max(...all.map((p) => p.box[at] + p.box[long]));
  const gap = (end - all[0]!.box[at] - all.reduce((n, p) => n + p.box[long], 0)) / (all.length - 1);
  let next = all[0]!.box[at];
  return all.reduce((d, { ids: some, box }) => {
    const by = next - box[at];
    next += box[long] + gap;
    return move(d, some, across ? by : 0, across ? 0 : by);
  }, doc);
}

export function duplicate(doc: Doc, ids: string[], by: number): { doc: Doc; ids: string[] } {
  const chosen = doc.shapes.filter((s) => ids.includes(s.id));
  const names = new Map(chosen.map((s) => [s.id, newId()]));
  const groups = new Map(chosen.filter((s) => s.group).map((s) => [s.group!, newId()]));
  const copies = chosen
    // A line without both of its ends would join nothing.
    .filter((s) => s.kind !== 'link' || (names.has(s.from!) && names.has(s.to!)))
    .map((s) => ({ ...s, id: names.get(s.id)!, x: s.x + by, y: s.y + by, group: s.group && groups.get(s.group), from: s.from && names.get(s.from), to: s.to && names.get(s.to), locked: false }));
  return { doc: { ...doc, shapes: [...doc.shapes, ...copies] }, ids: copies.map((s) => s.id) };
}

export const group = (doc: Doc, ids: string[]) => patch(doc, ids, { group: newId() });
export const ungroup = (doc: Doc, ids: string[]) => patch(doc, ids, { group: undefined });

export type Place = 'front' | 'forward' | 'backward' | 'back';
export function reorder(doc: Doc, ids: string[], place: Place): Doc {
  const [chosen, rest] = [doc.shapes.filter((s) => ids.includes(s.id)), doc.shapes.filter((s) => !ids.includes(s.id))];
  if (!chosen.length) return doc;
  if (place === 'front') return { ...doc, shapes: [...rest, ...chosen] };
  if (place === 'back') return { ...doc, shapes: [...chosen, ...rest] };
  const edge = place === 'forward' ? doc.shapes.lastIndexOf(chosen.at(-1)!) : doc.shapes.indexOf(chosen[0]!);
  const under = doc.shapes.slice(0, edge).filter((s) => !ids.includes(s.id)).length;
  const at = Math.min(rest.length, Math.max(0, under + (place === 'forward' ? 1 : -1)));
  return { ...doc, shapes: [...rest.slice(0, at), ...chosen, ...rest.slice(at)] };
}

/** Cut to a part of the page. What lies outside stays in the project and out of every export. */
export function crop(doc: Doc, box: Box): Doc {
  const x = Math.max(0, Math.round(box.x));
  const y = Math.max(0, Math.round(box.y));
  const w = Math.min(doc.w, Math.round(box.x + box.w)) - x;
  const h = Math.min(doc.h, Math.round(box.y + box.h)) - y;
  if (w < 8 || h < 8) return doc;
  return { ...doc, w, h, base: doc.base && { ...doc.base, x: doc.base.x - x, y: doc.base.y - y }, shapes: doc.shapes.map((s) => ({ ...s, x: s.x - x, y: s.y - y })) };
}

export interface Snap {
  dx: number;
  dy: number;
  /** Lines to show: across the page at x, or at y. */
  xs: number[];
  ys: number[];
}

/** Pull a moved box onto the grid, or onto the edges and middles of what lies around it. */
export function snap(doc: Doc, box: Box, ids: string[], near: number, grid: number): Snap {
  if (grid) return { dx: Math.round(box.x / grid) * grid - box.x, dy: Math.round(box.y / grid) * grid - box.y, xs: [], ys: [] };
  const others = [{ x: 0, y: 0, w: doc.w, h: doc.h }, ...doc.shapes.filter((s) => !ids.includes(s.id) && !s.hidden && s.kind !== 'link' && s.kind !== 'pen').slice(-60).map((s) => bounds(doc, s))];
  const one = (at: 'x' | 'y', long: 'w' | 'h'): [number, number[]] => {
    let best: { by: number; line: number } | null = null;
    for (const mine of [box[at], box[at] + box[long] / 2, box[at] + box[long]]) {
      for (const o of others) {
        for (const line of [o[at], o[at] + o[long] / 2, o[at] + o[long]]) {
          if (Math.abs(line - mine) <= near && (!best || Math.abs(line - mine) < Math.abs(best.by))) best = { by: line - mine, line };
        }
      }
    }
    return best ? [best.by, [best.line]] : [0, []];
  };
  const [[dx, xs], [dy, ys]] = [one('x', 'w'), one('y', 'h')];
  return { dx, dy, xs, ys };
}
