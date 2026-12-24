// The sheet a drawing is made on: a canvas for the drawing, and over it the frame of what is chosen.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { tx } from '../../lib/lang';
import * as arrange from './arrange';
import { around, bounds, boundsAll, corners, hasText, held, isLine, isPath, isUpright, made, middle, pointsOf, topmost, touches, turned, type Box, type Doc, type Kind, type Pt, type Shape, type Style, type Tool } from './model';
import { fontOf, grown, inkOn, inset, LINE, paint, type Drawable } from './render';

export interface View {
  scale: number;
  x: number;
  y: number;
}
export const ZOOM: [number, number] = [0.05, 16];

type Drag =
  | { kind: 'pan'; from: Pt; view: View }
  | { kind: 'path'; tool: Kind; path: Pt[] }
  | { kind: 'link'; from: string; at: Pt }
  | { kind: 'crop' | 'marquee'; from: Pt; to: Pt; keep: string[] }
  | { kind: 'move'; from: Pt; ids: string[]; box: Box }
  | { kind: 'size'; ids: string[]; handle: arrange.Handle }
  | { kind: 'turn'; ids: string[]; about: Pt; from: number }
  | { kind: 'point'; id: string; i: number }
  | { kind: 'erase'; ids: string[] };

const HANDLES: [arrange.Handle, number, number, string][] = [
  ['nw', 0, 0, 'nwse-resize'], ['n', 0.5, 0, 'ns-resize'], ['ne', 1, 0, 'nesw-resize'], ['e', 1, 0.5, 'ew-resize'],
  ['se', 1, 1, 'nwse-resize'], ['s', 0.5, 1, 'ns-resize'], ['sw', 0, 1, 'nesw-resize'], ['w', 0, 0.5, 'ew-resize'],
];
/** After one of these the tool stays: they are used many times in a row. */
const STAYS: Tool[] = ['pen', 'marker', 'step', 'redact', 'blur', 'eraser', 'pan', 'link'];

export interface StageProps {
  doc: Doc;
  picture: Drawable | null;
  tool: Tool;
  style: Style;
  chosen: string[];
  editing: string | null;
  view: View;
  grid: number;
  setView: (v: View) => void;
  setTool: (t: Tool) => void;
  choose: (ids: string[]) => void;
  setEditing: (id: string | null) => void;
  /** A finished step of the drawing. */
  commit: (doc: Doc, tag?: string) => void;
  seal: () => void;
  /** Keys that belong to the whole editor; says whether it took the key. */
  onKeys: (e: KeyboardEvent) => boolean;
  /** Size of the sheet on screen, for fitting the page. */
  onRoom: (w: number, h: number) => void;
  focus: RefObject<HTMLDivElement | null>;
}

export function Stage(p: StageProps) {
  const { doc, view, chosen, tool } = p;
  const box = p.focus;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState<[number, number]>([800, 600]);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** The drawing while something is being pulled; it becomes a step on release. */
  const [draft, setDraft] = useState<Doc | null>(null);
  const [lines, setLines] = useState<{ xs: number[]; ys: number[] }>({ xs: [], ys: [] });
  /** Points set one by one for a polygon or curve. */
  const [open, setOpen] = useState<Pt[]>([]);
  const [space, setSpace] = useState(false);
  const shown = draft ?? doc;

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      const [w, h] = [el.clientWidth || 800, el.clientHeight || 600];
      setRoom([w, h]);
      p.onRoom(w, h);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => setOpen([]), [tool]);

  const preview = useMemo((): Shape | null => {
    if (drag?.kind === 'path') return made(shown, drag.tool, drag.path, p.style);
    if (open.length > 1) return { ...made(shown, 'curve', open, p.style)!, kind: tool === 'polygon' ? 'polygon' : 'curve' };
    return null;
  }, [drag, open, shown, p.style, tool]);

  // One drawing per frame, and only when something changed.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const el = canvas.current;
      const ctx = el?.getContext('2d');
      if (!el || !ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const [w, h] = [Math.round(room[0] * dpr), Math.round(room[1] * dpr)];
      if (el.width !== w) el.width = w;
      if (el.height !== h) el.height = h;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(view.scale * dpr, 0, 0, view.scale * dpr, view.x * dpr, view.y * dpr);
      ctx.imageSmoothingQuality = 'high';
      paint(ctx, preview ? { ...shown, shapes: [...shown.shapes, preview] } : shown, {
        picture: p.picture,
        editing: p.editing,
        seen: { x: -view.x / view.scale, y: -view.y / view.scale, w: room[0] / view.scale, h: room[1] / view.scale },
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [shown, preview, view, room, p.picture, p.editing]);

  const at = (e: { clientX: number; clientY: number }): Pt => {
    const r = box.current!.getBoundingClientRect();
    return [(e.clientX - r.left - view.x) / view.scale, (e.clientY - r.top - view.y) / view.scale];
  };
  const slack = 6 / view.scale;
  const list = shown.shapes.filter((s) => chosen.includes(s.id));
  const only = list.length === 1 ? list[0]! : null;

  const finish = (made: Shape | null) => {
    if (!made) return;
    const shape = made.text === undefined ? made : grown(made);
    p.commit({ ...doc, shapes: [...doc.shapes, shape] });
    if (!STAYS.includes(made.kind)) p.setTool('select');
    p.choose(STAYS.includes(made.kind) ? [] : [shape.id]);
    if (made.text !== undefined) p.setEditing(shape.id);
  };
  const closePath = (points = open) => {
    setOpen([]);
    if (tool === 'polygon' || tool === 'curve') finish(made(doc, tool, points, p.style));
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLTextAreaElement) return;
    box.current!.focus({ preventScroll: true });
    if (e.button === 1 || (e.button === 0 && (space || tool === 'pan'))) {
      e.preventDefault();
      box.current!.setPointerCapture?.(e.pointerId);
      setDrag({ kind: 'pan', from: [e.clientX, e.clientY], view });
      return;
    }
    if (e.button !== 0) return;
    const at0 = at(e);
    if (tool === 'polygon' || tool === 'curve') {
      const near = open[0] && Math.hypot(at0[0] - open[0][0], at0[1] - open[0][1]) < slack * 2;
      const again = open.at(-1) && Math.hypot(at0[0] - open.at(-1)![0], at0[1] - open.at(-1)![1]) < slack / 2;
      if (near && tool === 'polygon' && open.length > 2) closePath();
      else if (!again) setOpen([...open, at0]);
      return;
    }
    box.current!.setPointerCapture?.(e.pointerId);
    const grip = (e.target as Element).getAttribute?.('data-grip');
    if (grip) {
      if (grip === 'turn') {
        const about = middle(only ?? boundsAll(shown, list));
        return setDrag({ kind: 'turn', ids: chosen, about, from: Math.atan2(at0[1] - about[1], at0[0] - about[0]) });
      }
      const point = /^point-(\d+)$/.exec(grip);
      if (point && only) return setDrag({ kind: 'point', id: only.id, i: Number(point[1]) });
      return setDrag({ kind: 'size', ids: chosen, handle: grip as arrange.Handle });
    }
    if (tool === 'crop') return setDrag({ kind: 'crop', from: at0, to: at0, keep: [] });
    if (tool === 'eraser') return erase({ kind: 'erase', ids: [] }, at0);
    if (tool === 'link') {
      const from = topmost(doc, at0, slack);
      return from && from.kind !== 'link' ? setDrag({ kind: 'link', from: from.id, at: at0 }) : undefined;
    }
    if (tool !== 'select') return setDrag({ kind: 'path', tool: tool as Kind, path: [pressed(at0, e)] });

    const hit = list.find((s) => !s.locked && touches(doc, s, at0, slack)) ?? topmost(doc, at0, slack);
    if (!hit) {
      const keep = e.shiftKey ? chosen : [];
      p.choose(keep);
      return setDrag({ kind: 'marquee', from: at0, to: at0, keep });
    }
    const group = arrange.wholeGroups(doc, [hit.id]);
    let ids = chosen;
    if (e.shiftKey) ids = chosen.includes(hit.id) ? chosen.filter((id) => !group.includes(id)) : [...chosen, ...group];
    else if (!chosen.includes(hit.id)) ids = group;
    p.choose(ids);
    if (ids.length) setDrag({ kind: 'move', from: at0, ids, box: boundsAll(doc, doc.shapes.filter((s) => ids.includes(s.id))) });
  };

  const erase = (d: Extract<Drag, { kind: 'erase' }>, to: Pt) => {
    const hit = topmost(draft ?? doc, to, slack);
    const ids = hit ? [...d.ids, hit.id] : d.ids;
    setDrag({ kind: 'erase', ids });
    if (hit) setDraft(arrange.remove(doc, ids));
  };

  const drawTo = (d: Drag, e: PointerEvent<HTMLDivElement>) => {
    const to = at(e);
    switch (d.kind) {
      case 'pan':
        return p.setView({ ...d.view, x: d.view.x + e.clientX - d.from[0], y: d.view.y + e.clientY - d.from[1] });
      case 'path': {
        // The browser gathers moves between frames; a stroke needs all of them.
        const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
        if (d.tool === 'pen' || d.tool === 'marker') return setDrag({ ...d, path: [...d.path, ...(all.length ? all.map((m) => pressed(at(m), m)) : [pressed(to, e)])] });
        return setDrag({ ...d, path: [d.path[0]!, e.shiftKey ? held(d.tool, d.path[0]!, to) : to] });
      }
      case 'link':
        return setDrag({ ...d, at: to });
      case 'crop':
      case 'marquee':
        return setDrag({ ...d, to });
      case 'erase':
        return erase(d, to);
      case 'move': {
        let [dx, dy] = [to[0] - d.from[0], to[1] - d.from[1]];
        // Held with Shift: along one direction only.
        if (e.shiftKey) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
        const pull = e.altKey ? null : arrange.snap(doc, { ...d.box, x: d.box.x + dx, y: d.box.y + dy }, d.ids, slack, p.grid);
        setLines(pull ?? { xs: [], ys: [] });
        return setDraft(arrange.move(doc, d.ids, dx + (pull?.dx ?? 0), dy + (pull?.dy ?? 0)));
      }
      case 'turn': {
        let by = Math.atan2(to[1] - d.about[1], to[0] - d.about[0]) - d.from;
        if (e.shiftKey) by = Math.round(by / (Math.PI / 12)) * (Math.PI / 12);
        return setDraft(arrange.rotated(doc, d.ids, by));
      }
      case 'point':
        return setDraft({ ...doc, shapes: doc.shapes.map((s) => (s.id === d.id ? arrange.pointMoved(s, d.i, to) : s)) });
      case 'size': {
        const now = doc.shapes.filter((s) => d.ids.includes(s.id));
        if (now.length === 1) {
          const next = arrange.resized(now[0]!, d.handle, to, e.shiftKey);
          return setDraft({ ...doc, shapes: doc.shapes.map((s) => (s.id === next.id ? (next.text === undefined ? next : grown(next)) : s)) });
        }
        const b = boundsAll(doc, now);
        const from: Pt = [d.handle.includes('w') ? b.x + b.w : b.x, d.handle.includes('n') ? b.y + b.h : b.y];
        const k = Math.max(0.05, Math.max(Math.abs(to[0] - from[0]) / (b.w || 1), Math.abs(to[1] - from[1]) / (b.h || 1)));
        return setDraft(arrange.scaled(doc, d.ids, from, k));
      }
    }
  };

  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const to = at(e);
    if (drag.kind === 'path') {
      const [free, from] = [drag.tool === 'pen' || drag.tool === 'marker', drag.path[0]!];
      finish(made(doc, drag.tool, free ? drag.path : [from, e.shiftKey ? held(drag.tool, from, to) : to], p.style));
    } else if (drag.kind === 'crop') {
      const cut = arrange.crop(doc, around([drag.from, to]));
      if (cut !== doc) {
        p.commit(cut);
        p.setTool('select');
      }
    } else if (drag.kind === 'marquee') {
      const area = around([drag.from, to]);
      const inArea = doc.shapes.filter((s) => {
        const b = bounds(doc, s);
        return !s.hidden && !s.locked && b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h;
      });
      p.choose([...new Set([...drag.keep, ...arrange.wholeGroups(doc, inArea.map((s) => s.id))])]);
    } else if (drag.kind === 'link') {
      const target = topmost(doc, to, slack);
      if (target && target.id !== drag.from && target.kind !== 'link') {
        const line = { ...made(doc, 'arrow', [[0, 0], [10, 10]], p.style)!, kind: 'link' as const, from: drag.from, to: target.id, pts: undefined, x: 0, y: 0, w: 0, h: 0 };
        p.commit({ ...doc, shapes: [...doc.shapes, line] });
      }
    } else if (draft) p.commit(draft);
    stop();
  };
  const stop = useCallback(() => {
    setDrag(null);
    setDraft(null);
    setLines({ xs: [], ys: [] });
  }, []);

  // Scrolling moves the page; with Ctrl it comes closer, towards the pointer.
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!e.ctrlKey) return p.setView({ ...view, x: view.x - (e.shiftKey ? e.deltaY : e.deltaX), y: view.y - (e.shiftKey ? 0 : e.deltaY) });
      const r = el.getBoundingClientRect();
      p.setView(zoomed(view, Math.exp(-e.deltaY / 400), [e.clientX - r.left, e.clientY - r.top]));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLTextAreaElement) return;
    const taken = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === 'Escape' && (drag || open.length || chosen.length || tool !== 'select')) {
      taken();
      stop();
      setOpen([]);
      if (!drag && !open.length) {
        p.choose([]);
        p.setTool('select');
      }
      return;
    }
    if (e.key === ' ') {
      taken();
      return setSpace(true);
    }
    if (e.key === 'Enter') {
      taken();
      if (open.length) return closePath();
      if (only && hasText(only.kind) && !only.locked) return p.setEditing(only.id);
      // Without a mouse: the tool's shape in the middle of what is seen.
      if (tool !== 'select' && tool !== 'pan' && tool !== 'eraser' && tool !== 'crop' && tool !== 'link') {
        const c: Pt = [(room[0] / 2 - view.x) / view.scale, (room[1] / 2 - view.y) / view.scale];
        const [w, h] = [160 / view.scale, 100 / view.scale];
        const path: Pt[] = tool === 'polygon' ? [[c[0], c[1] - h], [c[0] + w, c[1] + h], [c[0] - w, c[1] + h]] : tool === 'curve' ? [[c[0] - w, c[1]], [c[0], c[1] - h], [c[0] + w, c[1]]] : [[c[0] - w / 2, c[1] - h / 2], [c[0] + w / 2, c[1] + h / 2]];
        const shape = made(doc, tool, path, p.style);
        if (!shape) return;
        finish(shape);
        // Whatever the tool, the new shape can be moved with the arrow keys at once.
        p.setTool('select');
        p.choose([shape.id]);
      }
      return;
    }
    if (p.onKeys(e)) taken();
  };

  const screen = ([x, y]: Pt): Pt => [x * view.scale + view.x, y * view.scale + view.y];
  const frame = only && !isPath(only.kind) && only.kind !== 'link' ? corners(only) : list.length ? cornersOf(boundsAll(shown, list)) : [];
  const ring = frame.map(screen);
  const pulled = drag && drag.kind !== 'pan';
  const canPull = tool === 'select' && list.length > 0 && list.some((s) => !s.locked) && !p.editing && !(only && only.kind === 'link');
  const showBox = !(only && (isLine(only.kind) || only.kind === 'curve' || only.kind === 'polygon'));
  const grips = only && (isLine(only.kind) || only.kind === 'polygon' || only.kind === 'curve') ? pointsOf(only) : only?.kind === 'balloon' && only.pts ? [turned([only.x + only.pts[0]![0] * only.w, only.y + only.pts[0]![1] * only.h], middle(only), only.angle)] : [];
  const area = drag?.kind === 'crop' || drag?.kind === 'marquee' ? around([screen(drag.from), screen(drag.to)]) : null;
  const written = p.editing ? shown.shapes.find((s) => s.id === p.editing) : undefined;
  const cursor = space || tool === 'pan' ? (drag ? 'grabbing' : 'grab') : tool === 'select' ? 'default' : 'crosshair';

  return (
    <div
      ref={box}
      role="application"
      tabIndex={0}
      aria-label={tx('Çizim alanı')}
      aria-describedby="kz-draw-help"
      data-own-keys=""
      data-testid="draw-stage"
      className="relative h-full min-w-0 flex-1 touch-none overflow-hidden bg-obsidian select-none focus-visible:-outline-offset-2"
      style={{ cursor }}
      onPointerDown={down}
      onPointerMove={(e) => drag && drawTo(drag, e)}
      onPointerUp={up}
      onPointerCancel={stop}
      onDoubleClick={(e) => {
        if (open.length) return closePath();
        const hit = tool === 'select' && !(e.target instanceof HTMLTextAreaElement) && topmost(doc, at(e), slack);
        if (hit && hasText(hit.kind)) p.setEditing(hit.id);
      }}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => e.key === ' ' && setSpace(false)}
      onBlur={() => setSpace(false)}
    >
      <div aria-hidden="true" className="kz-paper pointer-events-none absolute" style={{ left: view.x, top: view.y, width: doc.w * view.scale, height: doc.h * view.scale }} />
      <canvas ref={canvas} data-testid="shot-canvas" data-page={`${doc.w}x${doc.h}`} aria-label={tx('Çizim')} className="pointer-events-none absolute inset-0 h-full w-full" />
      {p.grid > 0 && p.grid * view.scale > 5 && (
        <div aria-hidden="true" className="kz-grid pointer-events-none absolute" style={{ left: view.x, top: view.y, width: doc.w * view.scale, height: doc.h * view.scale, backgroundSize: `${p.grid * view.scale}px ${p.grid * view.scale}px` }} />
      )}
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full text-accent">
        {lines.xs.map((x) => <line key={`x${x}`} x1={screen([x, 0])[0]} x2={screen([x, 0])[0]} y1={0} y2="100%" stroke="currentColor" strokeDasharray="4 3" />)}
        {lines.ys.map((y) => <line key={`y${y}`} y1={screen([0, y])[1]} y2={screen([0, y])[1]} x1={0} x2="100%" stroke="currentColor" strokeDasharray="4 3" />)}
        {drag?.kind === 'link' && (() => {
          const from = shown.shapes.find((s) => s.id === drag.from);
          const [a, b] = [screen(middle(from ? bounds(shown, from) : { x: 0, y: 0, w: 0, h: 0 })), screen(drag.at)];
          return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="currentColor" strokeWidth={2} />;
        })()}
        {ring.length > 0 && showBox && <polygon points={ring.map((c) => c.join(',')).join(' ')} fill="none" stroke="currentColor" strokeWidth={1.5} />}
        {area && <rect x={area.x} y={area.y} width={area.w} height={area.h} fill="currentColor" fillOpacity={0.12} stroke="currentColor" />}
        {open.map((o, i) => <circle key={i} cx={screen(o)[0]} cy={screen(o)[1]} r={4} fill="currentColor" />)}
        {canPull && !(pulled && drag.kind === 'move') && (
          <g style={{ pointerEvents: 'all' }}>
            {showBox && (() => {
              const [a, b] = [ring[0]!, ring[1]!];
              const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
              const top: Pt = [(a[0] + b[0]) / 2 + ((b[1] - a[1]) / long) * 24, (a[1] + b[1]) / 2 - ((b[0] - a[0]) / long) * 24];
              // On a low or narrow box the middle grips would cover what is in it.
              const [wide, high] = [long > 44, Math.hypot(ring[3]![0] - a[0], ring[3]![1] - a[1]) > 44];
              const turns = !only || !isUpright(only.kind);
              return (
                <>
                  {turns && <line x1={(a[0] + b[0]) / 2} y1={(a[1] + b[1]) / 2} x2={top[0]} y2={top[1]} stroke="currentColor" />}
                  {turns && <circle data-grip="turn" cx={top[0]} cy={top[1]} r={6} className="fill-obsidian" stroke="currentColor" strokeWidth={1.5} style={{ cursor: 'grab' }} />}
                  {HANDLES.filter(([h]) => h.length === 2 || (only && (h === 'n' || h === 's' ? wide : high))).map(([h, u, v, c]) => {
                    const [x, y] = [ring[0]![0] + (ring[1]![0] - ring[0]![0]) * u + (ring[3]![0] - ring[0]![0]) * v, ring[0]![1] + (ring[1]![1] - ring[0]![1]) * u + (ring[3]![1] - ring[0]![1]) * v];
                    return <rect key={h} data-grip={h} x={x - 5} y={y - 5} width={10} height={10} rx={2.5} className="fill-obsidian" stroke="currentColor" strokeWidth={1.5} style={{ cursor: c }} />;
                  })}
                </>
              );
            })()}
            {grips.map((g, i) => <circle key={i} data-grip={`point-${i}`} cx={screen(g)[0]} cy={screen(g)[1]} r={5.5} className="fill-obsidian" stroke="currentColor" strokeWidth={1.5} style={{ cursor: 'move' }} />)}
          </g>
        )}
      </svg>
      {written && (
        <textarea
          key={written.id}
          autoFocus
          aria-label={tx('Yazı')}
          value={written.text ?? ''}
          onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
          onChange={(e) => p.commit({ ...doc, shapes: doc.shapes.map((s) => (s.id === written.id ? grown({ ...s, text: e.target.value }) : s)) }, `text:${written.id}`)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key !== 'Escape' && !(e.key === 'Enter' && e.ctrlKey)) return;
            e.preventDefault();
            box.current?.focus();
          }}
          onBlur={() => {
            p.setEditing(null);
            // A text without a letter would be an invisible thing to stumble over.
            if (written.kind === 'text' && !written.text?.trim()) p.commit(arrange.remove(doc, [written.id]), `text:${written.id}`);
            p.seal();
          }}
          className="absolute resize-none overflow-hidden border-0 bg-transparent p-0 outline-none select-text"
          style={{
            left: view.x + written.x * view.scale,
            top: view.y + written.y * view.scale,
            width: written.w,
            height: written.h,
            padding: inset(written),
            font: fontOf(written),
            lineHeight: LINE,
            color: written.kind === 'balloon' ? inkOn(written.fill ?? '#ffffff') : written.color,
            transformOrigin: '0 0',
            // Turned around its middle, like the shape itself.
            transform: `scale(${view.scale}) translate(${written.w / 2}px, ${written.h / 2}px) rotate(${written.angle}rad) translate(${-written.w / 2}px, ${-written.h / 2}px)`,
          }}
        />
      )}
    </div>
  );
}

const cornersOf = (b: Box): Pt[] => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
/** Only a pen says how hard it is pressed; a mouse always reports the same half. */
const pressed = ([x, y]: Pt, e: { pointerType: string; pressure: number }): Pt => (e.pointerType === 'pen' ? [x, y, Math.round(e.pressure * 100) / 100] : [x, y]);

/** Closer or farther, with the point under the pointer staying where it is. */
export function zoomed(view: View, by: number, [x, y]: Pt): View {
  const scale = Math.min(ZOOM[1], Math.max(ZOOM[0], view.scale * by));
  const k = scale / view.scale;
  return { scale, x: x - (x - view.x) * k, y: y - (y - view.y) * k };
}
