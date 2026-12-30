import { glow, sprite } from './world';

const SIDE = 48;
const ARMS = 6;

/** Far and middle flakes: a soft dot. On a light page it is white and seen by the blue shade under it, not by a line around it. */
export function softFlake(dark: boolean): HTMLCanvasElement {
  if (dark) return glow(24, [[0, 'rgba(255,255,255,.95)'], [0.45, 'rgba(240,246,255,.8)'], [1, 'rgba(230,240,255,0)']]);
  return sprite(24, 24, (b) => {
    for (const [y, r, inner, outer] of [[13.6, 10.4, 'rgba(92,126,178,.5)', 'rgba(92,126,178,0)'], [10.8, 8.6, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)']] as const) {
      const fill = b.createRadialGradient(12, y, 0, 12, y, r);
      fill.addColorStop(0, inner);
      fill.addColorStop(0.55, inner);
      fill.addColorStop(1, outer);
      b.fillStyle = fill;
      b.fillRect(0, 0, 24, 24);
    }
  });
}

/** Where the side twigs of each kind stand on its arm, and how long they are; the last number is its heart. */
const KINDS: readonly (readonly [twigs: readonly (readonly [at: number, long: number])[], heart: number])[] = [
  [[[0.45, 0.3], [0.7, 0.22]], 0.1],
  [[[0.62, 0.34]], 0.2],
  [[[0.35, 0.18], [0.55, 0.26], [0.78, 0.16]], 0.06],
  [[[0.8, 0.24]], 0.28],
  [[[0.5, 0.4]], 0.12],
  [[[0.4, 0.14], [0.66, 0.3]], 0.16],
];

/** Near flakes, six ways to grow. */
export function flakeStamps(dark: boolean): HTMLCanvasElement[] {
  return KINDS.map(([twigs, heart]) =>
    sprite(SIDE, SIDE, (g) => {
      const long = SIDE * 0.4;
      const star = () => {
        g.beginPath();
        for (let i = 0; i < ARMS; i++) {
          const way = (i / ARMS) * Math.PI * 2;
          const at = (along: number, aside = 0) => [SIDE / 2 + Math.cos(way + aside) * along, SIDE / 2 + Math.sin(way + aside) * along] as const;
          g.moveTo(SIDE / 2, SIDE / 2);
          g.lineTo(...at(long));
          for (const [where, twig] of twigs) {
            const [x, y] = at(long * where);
            for (const side of [-1, 1]) {
              g.moveTo(x, y);
              g.lineTo(x + Math.cos(way + side * 0.95) * long * twig, y + Math.sin(way + side * 0.95) * long * twig);
            }
          }
        }
        g.stroke();
      };
      g.lineCap = 'round';
      if (!dark) {
        g.strokeStyle = 'rgba(84,118,172,.5)';
        g.lineWidth = 5.4;
        star();
      }
      g.strokeStyle = dark ? 'rgba(244,248,255,.95)' : '#fff';
      g.lineWidth = 3;
      star();
      g.fillStyle = g.strokeStyle;
      g.beginPath();
      g.arc(SIDE / 2, SIDE / 2, long * heart + 1.5, 0, 7);
      g.fill();
    }),
  );
}
