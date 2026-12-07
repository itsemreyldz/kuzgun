// Drawing the marks of the screenshot editor onto its canvas.

export type Pen = 'arrow' | 'highlight' | 'blur';

export interface Mark {
  pen: Pen;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Block size of the blur: large enough that text under it cannot be read back. */
export const BLOCK = 14;

export function rectOf(m: Mark): { x: number; y: number; w: number; h: number } {
  return { x: Math.min(m.x1, m.x2), y: Math.min(m.y1, m.y2), w: Math.abs(m.x2 - m.x1), h: Math.abs(m.y2 - m.y1) };
}

/** The two short strokes of an arrow head at the end point. */
export function arrowHead(m: Mark, length: number): [number, number][] {
  const angle = Math.atan2(m.y2 - m.y1, m.x2 - m.x1);
  return [-1, 1].map((side) => [m.x2 - length * Math.cos(angle + side * 0.5), m.y2 - length * Math.sin(angle + side * 0.5)]);
}

export function draw(canvas: HTMLCanvasElement, base: HTMLImageElement, marks: Mark[]): void {
  canvas.width = base.naturalWidth;
  canvas.height = base.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const style = getComputedStyle(document.documentElement);
  const colour = (name: string) => style.getPropertyValue(name).trim();
  ctx.drawImage(base, 0, 0);
  const line = Math.max(4, Math.round(canvas.width / 300));
  for (const mark of marks) {
    const r = rectOf(mark);
    ctx.save();
    if (mark.pen === 'highlight') {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = colour('--color-warn');
      ctx.fillRect(r.x, r.y, r.w, r.h);
    } else if (mark.pen === 'blur' && r.w >= 1 && r.h >= 1) {
      // Shrink then enlarge: the original pixels are gone, not merely softened.
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round(r.w / BLOCK));
      small.height = Math.max(1, Math.round(r.h / BLOCK));
      small.getContext('2d')?.drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, small.width, small.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, small.width, small.height, r.x, r.y, r.w, r.h);
    } else if (mark.pen === 'arrow') {
      ctx.strokeStyle = colour('--kz-ghost');
      ctx.lineWidth = line;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(mark.x1, mark.y1);
      ctx.lineTo(mark.x2, mark.y2);
      const head = arrowHead(mark, line * 5);
      ctx.moveTo(...head[0]!);
      ctx.lineTo(mark.x2, mark.y2);
      ctx.lineTo(...head[1]!);
      ctx.stroke();
    }
    ctx.restore();
  }
}
