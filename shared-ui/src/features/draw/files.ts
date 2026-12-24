// Reading what a drawing starts from, with limits, and keeping one as a project file.

import { MAX_PIXELS, MAX_POINTS, MAX_SHAPES, MAX_SIDE, picturedDoc, type Doc, type Kind, type Picture, type Pt, type Shape } from './model';

export const PROJECT = 'kzdraw';
const MAX_BYTES = 60 * 1024 * 1024;
const KINDS: Record<Kind, true> = { pen: true, marker: true, line: true, arrow: true, double: true, rect: true, round: true, ellipse: true, polygon: true, curve: true, link: true, text: true, balloon: true, step: true, sticky: true, blur: true, redact: true };

/** Why a file was not opened. */
export class Refused extends Error {
  constructor(public reason: 'large' | 'picture' | 'svg' | 'project') {
    super(reason);
  }
}

/** Width and height as the file itself states them, read before any memory is set aside for the picture. */
export function sizeOf(b: Uint8Array): [number, number] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const word = (at: number, text: string) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
  if (b.length > 24 && b[0] === 0x89 && word(1, 'PNG')) return [v.getUint32(16), v.getUint32(20)];
  if (b.length > 30 && word(0, 'RIFF') && word(8, 'WEBP')) {
    if (word(12, 'VP8X')) return [1 + (v.getUint32(24, true) & 0xffffff), 1 + (v.getUint32(26, true) >>> 8)];
    if (word(12, 'VP8L')) {
      const bits = v.getUint32(21, true);
      return [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
    }
    if (word(12, 'VP8 ')) return [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
    return null;
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < b.length; ) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [v.getUint16(at + 7), v.getUint16(at + 5)];
    at += 2 + v.getUint16(at + 2);
  }
  return null;
}

export const fits = (w: number, h: number) => w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_PIXELS;

const ACTIVE = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'animate', 'animatemotion', 'animatetransform', 'set', 'handler', 'listener']);
const LOCAL = /^\s*(#|data:image\/(png|jpeg|webp);base64,)/i;

/** An SVG without commands, moving parts or anything fetched from elsewhere; otherwise nothing. */
export function plainSvg(text: string): SVGSVGElement | null {
  // Entities could hide or blow up what is checked below.
  if (/<!(DOCTYPE|ENTITY)/i.test(text)) return null;
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (root.nodeName.toLowerCase() !== 'svg' || root.querySelector('parsererror')) return null;
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (ACTIVE.has(el.localName.toLowerCase())) return null;
    if (el.localName.toLowerCase() === 'style' && /@import|url\(\s*(?!['"]?#)|\\/i.test(el.textContent ?? '')) return null;
    for (const { localName, value } of el.attributes) {
      const name = localName.toLowerCase();
      if (name.startsWith('on')) return null;
      if ((name === 'href' || name === 'src') && !LOCAL.test(value)) return null;
      if (/url\(\s*(?!['"]?#)/i.test(value)) return null;
    }
  }
  return root as unknown as SVGSVGElement;
}

const loaded = (src: string) =>
  new Promise<HTMLImageElement>((done, fail) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => fail(new Refused('picture'));
    image.src = src;
  });

export const pictureOf = (p: Picture) => loaded(p.src);

function redrawn(source: CanvasImageSource, w: number, h: number, type: string): string {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Refused('picture');
  ctx.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL(type, 0.95);
}

async function fromSvg(file: Blob): Promise<Doc> {
  const root = plainSvg(await file.text());
  if (!root) throw new Refused('svg');
  const view = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  let [w, h] = [parseFloat(root.getAttribute('width') ?? '') || view[2] || 800, parseFloat(root.getAttribute('height') ?? '') || view[3] || 600];
  const k = Math.min(1, 4096 / Math.max(w, h));
  [w, h] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  root.setAttribute('width', String(w));
  root.setAttribute('height', String(h));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }));
  try {
    return picturedDoc(redrawn(await loaded(url), w, h, 'image/png'), w, h);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A chosen file as a drawing. A picture is drawn anew, which drops its place, camera and other notes. */
export async function docOf(file: File): Promise<Doc> {
  if (file.size > MAX_BYTES) throw new Refused('large');
  if (file.name.toLowerCase().endsWith(`.${PROJECT}`)) return project(await file.text());
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) return fromSvg(file);
  const size = sizeOf(new Uint8Array(await file.arrayBuffer()));
  if (!size) throw new Refused('picture');
  if (!fits(...size)) throw new Refused('large');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Refused('picture');
  });
  try {
    return picturedDoc(redrawn(bitmap, bitmap.width, bitmap.height, file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'), bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

export async function docOfPng(png: string): Promise<Doc> {
  const src = `data:image/png;base64,${png}`;
  const image = await loaded(src);
  return picturedDoc(src, image.naturalWidth, image.naturalHeight);
}

export const projectText = (doc: Doc) => JSON.stringify({ kuzgun: 'drawing', ...doc });

/** A project file is somebody's data like any other: every value is checked before it is used. */
export function project(text: string): Doc {
  const refuse = (): never => {
    throw new Refused('project');
  };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return refuse();
  }
  if (raw?.kuzgun !== 'drawing' || raw.v !== 1 || !Array.isArray(raw.shapes) || raw.shapes.length > MAX_SHAPES) return refuse();
  const num = (v: unknown, low = -1e6, high = 1e6): number => (typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high ? v : refuse());
  const colour = (v: unknown): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : refuse());
  const maybe = <T>(v: unknown, read: (v: unknown) => T): T | undefined => (v === undefined || v === null ? undefined : read(v));
  const name = (v: unknown): string => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : refuse());
  const [w, h] = [num(raw.w, 1), num(raw.h, 1)];
  if (!fits(w, h)) throw new Refused('large');
  let points = 0;
  const shapes = (raw.shapes as Record<string, unknown>[]).map((s): Shape => {
    if (!s || typeof s !== 'object' || !Object.hasOwn(KINDS, String(s.kind))) return refuse();
    const pts = maybe(s.pts, (v) => {
      if (!Array.isArray(v) || (points += v.length) > MAX_POINTS) return refuse();
      return v.map((p: unknown): Pt => (Array.isArray(p) ? ([num(p[0]), num(p[1]), ...(p[2] === undefined ? [] : [num(p[2], 0, 1)])] as Pt) : refuse()));
    });
    return {
      id: name(s.id),
      kind: s.kind as Kind,
      x: num(s.x),
      y: num(s.y),
      w: num(s.w, 0),
      h: num(s.h, 0),
      angle: num(s.angle),
      color: colour(s.color),
      fill: maybe(s.fill, colour) ?? null,
      width: num(s.width, 0, 2000),
      dash: s.dash === true,
      cap: s.cap === 'butt' ? 'butt' : 'round',
      opacity: num(s.opacity, 0, 1),
      size: num(s.size, 1, 4000),
      ...(pts && { pts }),
      ...(typeof s.text === 'string' && { text: s.text.slice(0, 20_000) }),
      ...(s.n !== undefined && { n: num(s.n, 0) }),
      ...(maybe(s.from, name) && { from: name(s.from) }),
      ...(maybe(s.to, name) && { to: name(s.to) }),
      ...(maybe(s.group, name) && { group: name(s.group) }),
      ...(s.hidden === true && s.kind !== 'redact' && { hidden: true }),
      ...(s.locked === true && { locked: true }),
    };
  });
  if (new Set(shapes.map((s) => s.id)).size !== shapes.length) return refuse();
  const base = maybe(raw.base, (v): Picture => {
    const p = v as Record<string, unknown>;
    if (typeof p.src !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(p.src)) return refuse();
    const head = sizeOf(Uint8Array.from(atob(p.src.slice(p.src.indexOf(',') + 1, p.src.indexOf(',') + 1 + 65_536)), (c) => c.charCodeAt(0)));
    if (!head || !fits(...head)) throw new Refused('large');
    return { src: p.src, x: num(p.x), y: num(p.y), w: num(p.w, 1), h: num(p.h, 1) };
  });
  return { v: 1, w, h, back: maybe(raw.back, colour) ?? null, base: base ?? null, shapes };
}

