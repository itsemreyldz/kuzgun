import type { QrMatrix } from '../lib/types';

/** Quiet zone around the symbol, required by scanners. */
const MARGIN = 4;

export function qrPath(qr: QrMatrix): string {
  let d = '';
  qr.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '1') d += `M${x + MARGIN} ${y + MARGIN}h1v1h-1z`;
  });
  return d;
}

/** Black on white whatever the theme: phone cameras need the contrast. */
export function QrImage({ qr, label, size = 280 }: { qr: QrMatrix; label: string; size?: number }) {
  const side = qr.size + MARGIN * 2;
  return (
    <svg viewBox={`0 0 ${side} ${side}`} width={size} height={size} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={side} height={side} fill="white" />
      <path d={qrPath(qr)} fill="black" />
    </svg>
  );
}
