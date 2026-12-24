// A drawing as an SVG that holds shapes and nothing that acts: no commands, no addresses outside it.

import { beziers, inOrder, isRedacted, linkEnds, middle, pointsOf, type Doc, type Pt, type Shape } from './model';
import { headOf, inkOn, inset, LINE, linesOf, roundness, tailOf } from './render';

const n = (v: number) => String(Math.round(v * 100) / 100);
const at = ([x, y]: Pt) => `${n(x)} ${n(y)}`;
const text = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[^\t\n\r\u0020-\uFFFD]/gu, (c) => (c.codePointAt(0)! > 0xffff ? c : ''));

function part(doc: Doc, s: Shape): string {
  const line = `fill="none" stroke="${s.color}" stroke-width="${n(s.width)}" stroke-linecap="${s.cap}" stroke-linejoin="round"${s.dash ? ` stroke-dasharray="${n(s.width * 3)} ${n(s.width * 2.2)}"` : ''}`;
  const points = pointsOf(s);
  const turn = s.angle ? ` transform="rotate(${n((s.angle * 180) / Math.PI)} ${at(middle(s))})"` : '';
  const area = `fill="${s.fill ?? 'none'}" stroke="${s.color}" stroke-width="${n(s.width)}"${s.dash ? ` stroke-dasharray="${n(s.width * 3)} ${n(s.width * 2.2)}"` : ''}`;
  const words = (colour: string) =>
    `<text font-family="Segoe UI, sans-serif" font-size="${n(s.size)}" fill="${colour}" xml:space="preserve">${linesOf(s)
      .map((l, i) => `<tspan x="${n(s.x + inset(s))}" y="${n(s.y + inset(s) + (i + 0.5) * s.size * LINE + s.size * 0.35)}">${text(l)}</tspan>`)
      .join('')}</text>`;
  const [cx, cy] = middle(s);
  switch (s.kind) {
    case 'pen':
    case 'marker':
      if (points.length < 2) return points[0] ? `<circle cx="${n(points[0][0])}" cy="${n(points[0][1])}" r="${n(s.width / 2)}" fill="${s.color}"/>` : '';
      return `<path d="M${points.map(at).join('L')}" ${line}${s.kind === 'marker' ? ' style="mix-blend-mode:multiply"' : ''}/>`;
    case 'line':
    case 'arrow':
    case 'double':
    case 'link': {
      const ends = s.kind === 'link' ? linkEnds(doc, s) : (points as [Pt, Pt]);
      if (!ends || ends.length < 2) return '';
      const heads = s.kind === 'line' ? [] : [headOf(ends[0], ends[1], s.width * 4.5)];
      const tips = [ends[1], ends[0]];
      if (s.kind === 'double') heads.push(headOf(ends[1], ends[0], s.width * 4.5));
      return `<path d="M${at(ends[0])}L${at(ends[1])}" ${line}/>` + heads.map(([a, b], i) => `<path d="M${at(a!)}L${at(tips[i]!)}L${at(b!)}" fill="none" stroke="${s.color}" stroke-width="${n(s.width)}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    }
    case 'curve':
      return points.length < 2 ? '' : `<path d="M${at(points[0]!)}${beziers(points).map(([, c, d, b]) => `C${at(c)} ${at(d)} ${at(b)}`).join('')}" ${line}/>`;
    case 'polygon':
      return `<path d="M${points.map(at).join('L')}Z" ${area} stroke-linejoin="round"/>`;
    case 'ellipse':
      return `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(s.w / 2)}" ry="${n(s.h / 2)}" ${area}${turn}/>`;
    case 'step':
      return `<g${turn}><ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(s.w / 2)}" ry="${n(s.h / 2)}" fill="${s.color}"/><text x="${n(cx)}" y="${n(cy + s.h * 0.2)}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-weight="600" font-size="${n(s.h * 0.55)}" fill="${inkOn(s.color)}">${n(s.n ?? 1)}</text></g>`;
    case 'text':
      return `<g${turn}>${words(s.color)}</g>`;
    case 'rect':
    case 'round':
    case 'sticky':
    case 'balloon': {
      const r = s.kind === 'rect' ? 0 : roundness(s);
      const box = (paint: string) => `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}" rx="${n(r)}" ${paint}/>`;
      if (s.kind === 'sticky') return `<g${turn}>${box(`fill="${s.fill ?? 'none'}"`)}${words(s.color)}</g>`;
      if (s.kind !== 'balloon') return `<g${turn}>${box(area)}</g>`;
      const tail = tailOf(s);
      const foot = (paint: string) => (tail ? `<path d="M${at(tail[0])}L${at(tail[2])}L${at(tail[1])}Z" ${paint}/>` : '');
      const edge = `fill="none" stroke="${s.color}" stroke-width="${n(s.width * 2)}"`;
      const inner = `fill="${s.fill ?? '#ffffff'}"`;
      return `<g${turn}>${box(edge)}${foot(edge)}${box(inner)}${foot(inner)}${words(inkOn(s.fill ?? '#ffffff'))}</g>`;
    }
    default:
      return '';
  }
}

/**
 * `picture`: the page's picture with its blurs, cut to the page. A drawing with a redaction is
 * given whole as that picture instead, because shapes under it could be uncovered again.
 */
export function toSvg(doc: Doc, picture: string | null): string {
  const image = picture ? `<image width="${n(doc.w)}" height="${n(doc.h)}" href="${picture}"/>` : '';
  const shapes = isRedacted(doc) ? '' : inOrder(doc.shapes).filter((s) => !s.hidden).map((s) => (s.opacity < 1 ? `<g opacity="${n(s.opacity)}">${part(doc, s)}</g>` : part(doc, s))).join('');
  const back = doc.back && !picture ? `<rect width="100%" height="100%" fill="${doc.back}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(doc.w)}" height="${n(doc.h)}" viewBox="0 0 ${n(doc.w)} ${n(doc.h)}">${back}${image}${shapes}</svg>`;
}
