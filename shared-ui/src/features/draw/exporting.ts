// Handing a drawing on: as a picture, an SVG, a PDF, a project file, a copy or on paper.

import { bridge } from '../../lib/bridge';
import { PROJECT, projectText } from './files';
import { isRedacted, type Doc } from './model';
import { flat, type Drawable } from './render';
import { toSvg } from './svg';

export type Format = 'png' | 'webp' | 'svg' | 'pdf' | 'project';

const data = (canvas: HTMLCanvasElement, type: string) => canvas.toDataURL(type, 0.92).split(',')[1] ?? '';

/** The SVG of a drawing; one with a redaction is a single flat picture. */
export function svgOf(doc: Doc, picture: Drawable | null): string {
  if (isRedacted(doc)) return toSvg(doc, flat(doc, picture, 'image/png').toDataURL('image/png'));
  return toSvg(doc, doc.base ? flat(doc, picture, 'image/png', 1, true).toDataURL('image/png') : null);
}

/** Written where the user chooses; nothing, when that was cancelled. */
export function save(doc: Doc, picture: Drawable | null, format: Format, name: string, scale = 1): Promise<string | null> {
  if (format === 'svg') return bridge.textSave(`${name}.svg`, svgOf(doc, picture));
  if (format === 'project') return bridge.textSave(`${name}.${PROJECT}`, projectText(doc));
  if (format === 'pdf') return bridge.studioFlatten([{ jpeg: data(flat(doc, picture, 'image/jpeg'), 'image/jpeg'), width: Math.max(1, doc.w * 0.75), height: Math.max(1, doc.h * 0.75) }], name);
  return bridge.saveImage(name, data(flat(doc, picture, `image/${format}`, scale), `image/${format}`));
}

export async function copy(doc: Doc, picture: Drawable | null): Promise<void> {
  const blob = await new Promise<Blob | null>((done) => flat(doc, picture, 'image/png').toBlob(done, 'image/png'));
  if (!blob) throw new Error('empty');
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

/** The window's own print dialog, with the drawing as the only thing on the paper. */
export async function print(doc: Doc, picture: Drawable | null): Promise<void> {
  const sheet = document.createElement('div');
  sheet.className = 'kz-print';
  const image = new Image();
  image.src = flat(doc, picture, 'image/png').toDataURL('image/png');
  sheet.append(image);
  await image.decode();
  document.body.append(sheet);
  document.documentElement.dataset.printing = '';
  try {
    window.print();
  } finally {
    delete document.documentElement.dataset.printing;
    sheet.remove();
  }
}
