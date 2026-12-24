import { describe, expect, it, vi } from 'vitest';
import * as arrange from './arrange';
import { docOf, plainSvg, project, projectText, sizeOf } from './files';
import * as hist from './history';
import { bounds, corners, firstStyle, held, linkEnds, made, newDoc, picturedDoc, pointsOf, topmost, touches, type Doc, type Kind, type Pt, type Shape } from './model';
import { paint } from './render';
import { toSvg } from './svg';

const page = newDoc(1000, 800);
const style = firstStyle(page);
const shape = (kind: Kind, path: Pt[], over: Partial<Shape> = {}, doc = page): Shape => ({ ...made(doc, kind, path, style)!, ...over });
const withShapes = (...shapes: Shape[]): Doc => ({ ...page, shapes });
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));
const rect = (id: string, x: number, y: number, w = 100, h = 50, over: Partial<Shape> = {}) => shape('rect', [[x, y], [x + w, y + h]], { id, ...over });

describe('shapes', () => {
  it('makes nothing of a click where a drag is meant, and something where a click is enough', () => {
    for (const kind of ['rect', 'ellipse', 'line', 'arrow', 'redact', 'blur', 'polygon'] as const) expect(made(page, kind, [[5, 5], [5, 5]], style)).toBeNull();
    expect(shape('text', [[5, 5]])).toMatchObject({ x: 5, y: 5, text: '' });
    const first = shape('step', [[50, 50]]);
    expect([first.n, first.x + first.w / 2]).toEqual([1, 50]);
    expect(made(withShapes(first), 'step', [[9, 9]], style)!.n).toBe(2);
  });

  it('keeps its points through a turn, a new size and a moved point', () => {
    const line = shape('arrow', [[100, 100], [300, 100]]);
    const doc = arrange.rotated(withShapes(line), [line.id], Math.PI / 2);
    near(pointsOf(doc.shapes[0]!).flat() as number[], [200, 0, 200, 200]);
    const bent = arrange.pointMoved(doc.shapes[0]!, 1, [400, 400]);
    near(pointsOf(bent).flat() as number[], [200, 0, 400, 400]);
  });

  it('holds lines to 15 degrees and boxes to squares', () => {
    near(held('line', [0, 0], [100, 4]) as number[], [Math.hypot(100, 4), 0]);
    expect(held('rect', [0, 0], [-30, 50])).toEqual([-50, 50]);
  });

  it('is touched on its edge, or anywhere when it is filled', () => {
    const r = rect('r', 100, 100, 200, 100);
    expect([touches(page, r, [100, 150], 4), touches(page, r, [200, 150], 4), touches(page, { ...r, fill: '#ffffff' }, [200, 150], 4)]).toEqual([true, false, true]);
    const turned = { ...r, fill: '#ffffff', angle: Math.PI / 2 };
    expect([touches(page, turned, [200, 60], 1), touches(page, turned, [110, 150], 1)]).toEqual([true, false]);
    const locked = { ...r, fill: '#ffffff', locked: true };
    expect(topmost(withShapes(locked), [200, 150], 1)).toBeUndefined();
  });

  it('joins two shapes from edge to edge, wherever they are moved', () => {
    const doc = withShapes(rect('a', 0, 0, 100, 100), rect('b', 300, 0, 100, 100), { ...rect('l', 0, 0), kind: 'link', from: 'a', to: 'b' });
    expect(linkEnds(doc, doc.shapes[2]!)).toEqual([[100, 50], [300, 50]]);
    expect(linkEnds(arrange.move(doc, ['b'], 0, 0), doc.shapes[2]!)).not.toBeNull();
    expect(arrange.remove(doc, ['a']).shapes.map((s) => s.id)).toEqual(['b']);
  });
});

describe('arranging', () => {
  it('leaves the opposite corner of a turned box where it is', () => {
    const s = rect('r', 100, 100, 200, 100, { angle: 0.6 });
    const next = arrange.resized(s, 'se', [420, 380], false);
    near(corners(next)[0] as number[], corners(s)[0] as number[]);
    near(corners(next)[2] as number[], [420, 380]);
    const kept = arrange.resized(rect('k', 0, 0, 200, 100), 'se', [400, 120], true);
    expect([kept.w, kept.h]).toEqual([400, 200]);
  });

  it('lines up, spreads out and moves groups as one', () => {
    const doc = withShapes(rect('a', 0, 0), rect('b', 130, 40, 100, 50, { group: 'g' }), rect('c', 260, 80, 40, 50, { group: 'g' }), rect('d', 700, 200));
    expect(arrange.wholeGroups(doc, ['b'])).toEqual(['b', 'c']);
    const top = arrange.align(doc, ['a', 'b', 'c', 'd'], 'top');
    expect(top.shapes.map((s) => s.y)).toEqual([0, 0, 40, 0]);
    const even = arrange.distribute(doc, ['a', 'b', 'c', 'd'], true).shapes;
    expect(even[1]!.x - 100).toBeCloseTo(even[3]!.x - (even[2]!.x + 40));
    expect(arrange.align(doc, ['a'], 'center').shapes[0]!.x).toBe(450);
  });

  it('copies a joining line only with both of its ends', () => {
    const doc = withShapes(rect('a', 0, 0), rect('b', 300, 0), { ...rect('l', 0, 0), kind: 'link', from: 'a', to: 'b' });
    expect(arrange.duplicate(doc, ['a', 'l'], 10).ids).toHaveLength(1);
    const both = arrange.duplicate(doc, ['a', 'b', 'l'], 10);
    const [a, b, l] = both.doc.shapes.slice(3);
    expect([l!.from, l!.to]).toEqual([a!.id, b!.id]);
  });

  it('orders, crops and leaves locked shapes alone', () => {
    const doc = withShapes(rect('a', 10, 10), rect('b', 20, 20), rect('c', 30, 30, 100, 50, { locked: true }));
    const ids = (d: Doc) => d.shapes.map((s) => s.id).join('');
    expect([ids(arrange.reorder(doc, ['a'], 'forward')), ids(arrange.reorder(doc, ['a'], 'front')), ids(arrange.reorder(doc, ['c'], 'backward')), ids(arrange.reorder(doc, ['a'], 'backward'))]).toEqual(['bac', 'bca', 'acb', 'abc']);
    expect(arrange.move(doc, ['c'], 5, 5).shapes[2]).toBe(doc.shapes[2]);
    const cut = arrange.crop(doc, { x: 10, y: 10, w: 5000, h: 100 });
    expect([cut.w, cut.h, cut.shapes[0]!.x]).toEqual([990, 100, 0]);
    expect(arrange.crop(doc, { x: 0, y: 0, w: 2, h: 2 })).toBe(doc);
  });

  it('pulls a moved box to the grid or to its neighbours', () => {
    const doc = withShapes(rect('a', 100, 100), rect('b', 0, 0));
    expect(arrange.snap(doc, { x: 103, y: 300, w: 60, h: 20 }, ['b'], 5, 0)).toMatchObject({ dx: -3, dy: 0, xs: [100] });
    expect(arrange.snap(doc, { x: 103, y: 311, w: 60, h: 20 }, ['b'], 5, 20)).toMatchObject({ dx: -3, dy: 9 });
  });
});

describe('undo', () => {
  it('joins steps of the same kind, keeps a bounded past and knows what was saved', () => {
    let h = hist.start(page);
    h = hist.push(h, { ...page, w: 1 }, 'text:a');
    h = hist.push(h, { ...page, w: 2 }, 'text:a');
    expect(h.past).toHaveLength(1);
    h = hist.push(hist.seal(h), { ...page, w: 3 }, 'text:a');
    expect(hist.undo(h).now.w).toBe(2);
    expect(hist.redo(hist.undo(h)).now.w).toBe(3);
    expect(hist.isDirty(hist.undo(hist.undo(h)))).toBe(false);
    for (let i = 0; i < 250; i++) h = hist.push(h, { ...page, w: 10 + i });
    expect(h.past).toHaveLength(hist.STEPS);
  });
});

/** Records what is painted, in order. */
function painted(doc: Doc, seen?: { x: number; y: number; w: number; h: number }) {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (state, name: string) => (name in state ? state[name] : (...args: unknown[]) => void calls.push(`${name}:${name.startsWith('fill') ? `${String(state.fillStyle)}:` : ''}${args.map((a) => (typeof a === 'number' ? Math.round(a) : typeof a)).join()}`)),
    set: (state, name: string, value) => ((state[name] = value), true),
  }) as unknown as CanvasRenderingContext2D;
  paint(ctx, doc, { picture: null, seen });
  return calls;
}

describe('painting', () => {
  it('puts a redaction over everything in whole pixels, even one a file calls hidden', () => {
    const doc = withShapes({ ...shape('redact', [[10.4, 10.4], [50.2, 30.2]]), hidden: true }, rect('r', 0, 0, 100, 100, { fill: '#3e63dd' }));
    const fills = painted(doc).filter((c) => c.startsWith('fill'));
    expect(fills.at(-1)).toBe('fillRect:#000000:9,9,43,23');
  });

  it('does not draw what is not on screen', () => {
    const doc = withShapes(rect('far', 900, 700, 50, 50), rect('here', 10, 10, 50, 50));
    expect(painted(doc, { x: 0, y: 0, w: 200, h: 200 }).filter((c) => c.startsWith('rect:')).length).toBe(2);
    expect(painted(doc).filter((c) => c.startsWith('rect:')).length).toBe(3);
  });
});

describe('svg', () => {
  const secret = shape('text', [[10, 10], [200, 40]], { text: 'gizli <script>&"' });
  it('holds shapes, escapes text and is itself an acceptable svg', () => {
    const all = (['pen', 'marker', 'line', 'arrow', 'double', 'rect', 'round', 'ellipse', 'balloon', 'step', 'sticky'] as const).map((k, i) => shape(k, [[i * 20, 10], [i * 20 + 90, 90]]));
    const out = toSvg(withShapes(secret, ...all, shape('polygon', [[0, 0], [9, 0], [9, 9]]), shape('curve', [[0, 0], [9, 0], [9, 9]])), null);
    expect(out).not.toContain('<script>');
    const root = plainSvg(out);
    expect(root?.querySelectorAll('path, rect, ellipse, text').length).toBeGreaterThan(14);
    expect(root?.querySelector('text')?.textContent).toBe('gizli <script>&"');
  });

  it('gives a drawing with a redaction as one flat picture', () => {
    const out = toSvg(withShapes(secret, shape('redact', [[0, 0], [300, 60]])), 'data:image/png;base64,AAAA');
    expect(out).not.toContain('gizli');
    expect(plainSvg(out)?.children.length).toBe(1);
  });

  it('refuses commands, moving parts and anything from elsewhere', () => {
    const svg = (inner: string, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${inner}</svg>`;
    expect(plainSvg(svg('<rect width="5" height="5" fill="url(#a)"/>'))).not.toBeNull();
    for (const bad of [
      svg('<script>1</script>'), svg('<rect/>', 'onload="x()"'), svg('<foreignObject/>'), svg('<image href="https://a.example/x.png"/>'), svg('<image xlink:href="//a.example/x.png"/>'),
      svg('<a href="javascript:1"><rect/></a>'), svg('<rect fill="url(https://a.example/#x)"/>'), svg('<style>@import "x"</style>'), svg('<style>*{fill:url(http://x)}</style>'), svg('<animate/>'),
      `<!DOCTYPE svg [<!ENTITY a "b">]>${svg('')}`, '<html/>', 'not xml',
    ]) expect(plainSvg(bad), bad).toBeNull();
  });
});

describe('files', () => {
  const png = (w: number, h: number) => {
    const b = new Uint8Array(40);
    b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    new DataView(b.buffer).setUint32(16, w);
    new DataView(b.buffer).setUint32(20, h);
    return b;
  };
  it('reads the size of a picture before opening it, and refuses a giant one', async () => {
    expect(sizeOf(png(640, 480))).toEqual([640, 480]);
    expect(sizeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 11, 8, 1, 0, 2, 0, 3, 0, 0]))).toEqual([512, 256]);
    const webp = new Uint8Array(40);
    webp.set([...'RIFF....WEBPVP8X'].map((c) => c.charCodeAt(0)));
    webp.set([0x7f, 2, 0, 0xdf, 1, 0], 24);
    expect(sizeOf(webp)).toEqual([640, 480]);
    const bitmap = vi.fn();
    vi.stubGlobal('createImageBitmap', bitmap);
    await expect(docOf(new File([png(60_000, 60_000)], 'bomba.png', { type: 'image/png' }))).rejects.toMatchObject({ reason: 'large' });
    await expect(docOf(new File(['merhaba'], 'a.png', { type: 'image/png' }))).rejects.toMatchObject({ reason: 'picture' });
    expect(bitmap).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('opens a project again just as it was, letters of every kind included', () => {
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...png(20, 10)))}`;
    const doc: Doc = { ...picturedDoc(src, 20, 10), shapes: [shape('text', [[1, 1], [9, 9]], { text: 'Şırıltı — 漢字 🙂\nikinci' }), shape('pen', [[0, 0, 0.25], [5, 5, 0.75]]), rect('r', 1, 1, 9, 9, { locked: true, group: 'g', hidden: true })] };
    expect(project(projectText(doc))).toEqual(JSON.parse(JSON.stringify(doc)));
    expect(bounds(doc, doc.shapes[1]!)).toEqual({ x: 0, y: 0, w: 5, h: 5 });
  });

  it('refuses a project that is not one, or asks for something it should not', () => {
    const good = JSON.parse(projectText(withShapes(rect('a', 0, 0)))) as Record<string, unknown> & { shapes: Record<string, unknown>[] };
    const change = (over: object, inShape: object = {}) => JSON.stringify({ ...good, ...over, shapes: [{ ...good.shapes[0], ...inShape }] });
    expect(project(change({})).shapes).toHaveLength(1);
    for (const bad of ['{', 'null', '{}', change({ v: 2 }), change({ w: 1e9 }), change({ base: { src: 'https://a.example/x.png', x: 0, y: 0, w: 1, h: 1 } }), change({}, { kind: 'constructor' }), change({}, { color: 'url(x)' }), change({}, { x: null }), change({}, { id: '"><' }), change({}, { pts: [[1]] })]) expect(() => project(bad), bad).toThrow();
    expect(project(change({}, { kind: 'redact', hidden: true })).shapes[0]!.hidden).toBeUndefined();
  });
});
