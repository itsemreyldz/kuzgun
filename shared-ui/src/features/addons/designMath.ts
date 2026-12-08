// Colour notations and distances for the designer tool.

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

export const toHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();

export function toHsl(r: number, g: number, b: number): string {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const light = (max + min) / 2;
  const span = max - min;
  const saturation = span === 0 ? 0 : span / (1 - Math.abs(2 * light - 1));
  const hue = span === 0 ? 0 : max === x ? ((y - z) / span + 6) % 6 : max === y ? (z - x) / span + 2 : (x - y) / span + 4;
  return `hsl(${Math.round(hue * 60)}, ${Math.round(saturation * 100)}%, ${Math.round(light * 100)}%)`;
}

export interface Point {
  x: number;
  y: number;
}

/** Between two points of the picture, in the page's own pixels. */
export function measure(a: Point, b: Point, scale: number): { width: number; height: number; length: number } {
  const width = Math.abs(b.x - a.x) / scale;
  const height = Math.abs(b.y - a.y) / scale;
  return { width: Math.round(width), height: Math.round(height), length: Math.round(Math.hypot(width, height)) };
}
