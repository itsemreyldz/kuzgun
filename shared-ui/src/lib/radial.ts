// Geometry for the radial command ring (pure, unit-tested).

export interface Point {
  x: number;
  y: number;
}

/** Item centres on a circle, first item at 12 o'clock, clockwise. */
export function ringPositions(count: number, radius: number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / count;
    return { x: Math.round(Math.cos(a) * radius * 1000) / 1000, y: Math.round(Math.sin(a) * radius * 1000) / 1000 };
  });
}

/**
 * Which segment does the pointer offset (dx, dy from the ring centre) select?
 * Returns -1 inside the dead zone so letting go in the middle cancels.
 */
export function pickSegment(dx: number, dy: number, count: number, deadZone: number): number {
  if (count <= 0 || Math.hypot(dx, dy) < deadZone) return -1;
  // angle measured clockwise from 12 o'clock, in [0, 2π)
  let a = Math.atan2(dy, dx) + Math.PI / 2;
  a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const seg = (2 * Math.PI) / count;
  return Math.floor((a + seg / 2) / seg) % count;
}

/** Keep the whole ring inside the viewport. */
export function clampCenter(p: Point, radius: number, margin: number, vw: number, vh: number): Point {
  const m = radius + margin;
  return {
    x: Math.min(Math.max(p.x, m), Math.max(m, vw - m)),
    y: Math.min(Math.max(p.y, m), Math.max(m, vh - m)),
  };
}

/** Window event that opens the ring (optionally at `detail: { x, y }`, otherwise in the middle). */
export const OPEN_RING_EVENT = 'kuzgun:open-ring';

/** Open the ring in "sticky" (click / keyboard) mode from anywhere. */
export function openRing(at?: Point): void {
  window.dispatchEvent(new CustomEvent(OPEN_RING_EVENT, { detail: at }));
}
