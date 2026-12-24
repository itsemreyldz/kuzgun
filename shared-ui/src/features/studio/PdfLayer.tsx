// The marks over the shown page, and the pointer that makes them.

import { useState, type PointerEvent } from 'react';
import { drawn, type Mark, type Point, type Tool } from './marks';

export function Layer({ marks, tool, add }: { marks: Mark[]; tool: Tool; add: (from: Point, path: Point[]) => void }) {
  const [drag, setDrag] = useState<{ from: Point; path: Point[] } | null>(null);
  const at = (e: PointerEvent<SVGSVGElement>): Point => {
    const box = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - box.left) / (box.width || 1), (e.clientY - box.top) / (box.height || 1)];
  };
  const preview = drag ? drawn(tool, 0, drag.from, drag.path) : null;
  return (
    <svg
      data-testid="pdf-layer"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture?.(e.pointerId);
        setDrag({ from: at(e), path: [] });
      }}
      onPointerMove={(e) => {
        const point = at(e);
        setDrag((d) => d && { ...d, path: [...d.path, point] });
      }}
      onPointerUp={(e) => {
        if (drag) add(drag.from, [...drag.path, at(e)]);
        setDrag(null);
      }}
    >
      {[...marks, ...(preview ? [preview] : [])].map((m, i) =>
        m.kind === 'note' ? (
          <rect key={i} x={m.x} y={m.y} width={0.03} height={0.02} fill="rgb(255,217,0)" stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ) : m.kind === 'ink' ? (
          <polyline key={i} points={m.points.map((p) => p.join(',')).join(' ')} fill="none" stroke="#0d1a73" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ) : (
          <rect key={i} x={m.x} y={m.y} width={m.w} height={m.h} fill={m.kind === 'redact' ? '#000' : 'rgba(255,217,0,0.4)'} />
        ),
      )}
    </svg>
  );
}
