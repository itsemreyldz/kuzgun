// Marks on a PDF page, in fractions of the page as it is shown.

export type Tool = 'redact' | 'highlight' | 'ink';
export type Box = { page: number; kind: 'redact' | 'highlight'; x: number; y: number; w: number; h: number; label?: string };
export type Ink = { page: number; kind: 'ink'; points: [number, number][] };
export type Mark = Box | Ink;
export type Point = [number, number];

const MIN_SIDE = 0.004;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** The mark a drag from `from` through `path` makes, or nothing for a mere click. */
export function drawn(tool: Tool, page: number, from: Point, path: Point[]): Mark | null {
  if (tool === 'ink') {
    return path.length ? { page, kind: 'ink', points: [from, ...path].map(([x, y]) => [clamp(x), clamp(y)]) } : null;
  }
  const to = path.at(-1) ?? from;
  const [left, right] = [clamp(Math.min(from[0], to[0])), clamp(Math.max(from[0], to[0]))];
  const [top, bottom] = [clamp(Math.min(from[1], to[1])), clamp(Math.max(from[1], to[1]))];
  if (right - left < MIN_SIDE || bottom - top < MIN_SIDE) return null;
  return { page, kind: tool, x: left, y: top, w: right - left, h: bottom - top };
}

/** Burn the marks into a drawn page. Redactions last, so that nothing lies over them. */
export function paint(ctx: CanvasRenderingContext2D, width: number, height: number, marks: Mark[]) {
  const order = { highlight: 0, ink: 1, redact: 2 };
  for (const mark of [...marks].sort((a, b) => order[a.kind] - order[b.kind])) {
    ctx.save();
    if (mark.kind === 'ink') {
      ctx.strokeStyle = '#0d1a73';
      ctx.lineWidth = Math.max(2, width / 400);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      mark.points.forEach(([x, y], i) => (i ? ctx.lineTo(x * width, y * height) : ctx.moveTo(x * width, y * height)));
      ctx.stroke();
    } else if (mark.kind === 'highlight') {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgba(255, 217, 0, 0.4)';
      ctx.fillRect(mark.x * width, mark.y * height, mark.w * width, mark.h * height);
    } else {
      // Whole pixels, outwards, so no sliver of a letter stays at an edge.
      const left = Math.floor(mark.x * width) - 1;
      const top = Math.floor(mark.y * height) - 1;
      ctx.fillStyle = '#000';
      ctx.fillRect(left, top, Math.ceil((mark.x + mark.w) * width) + 1 - left, Math.ceil((mark.y + mark.h) * height) + 1 - top);
    }
    ctx.restore();
  }
}

/** The page picture with its marks, as the JPEG the new file is made of. */
export async function burn(png: string, marks: Mark[]): Promise<string> {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0);
  paint(ctx, canvas.width, canvas.height, marks);
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!;
}
