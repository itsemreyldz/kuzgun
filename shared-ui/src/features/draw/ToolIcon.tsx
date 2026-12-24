// The icons of the drawing tools, on the same 24 px grid and line as the others.
import type { Tool } from './model';

const PATHS: Record<Tool | 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down' | 'front' | 'back' | 'undo' | 'redo', string> = {
  select: 'M5 4l6 15 2.2-6.3L19.5 10.5z',
  pan: 'M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-1V5a1.5 1.5 0 0 1 3 0v6m0-4a1.5 1.5 0 0 1 3 0v7a6 6 0 0 1-6 6c-3 0-4-1.5-5.5-4L4 13a1.5 1.5 0 0 1 2.5-1.5L8 13.5',
  crop: 'M7 3v14h14M3 7h14v14',
  eraser: 'M9 20h11M5.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 20H8.5l-3-3a1 1 0 0 1 0-1.5zM10 11l5 5',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  marker: 'M4 20h7M7 16l9.5-10.5 3 3L9 18l-3 .5zM13.5 9l3 3',
  line: 'M5 19L19 5',
  arrow: 'M5 19L19 5M11 5h8v8',
  double: 'M5 19L19 5M13 5h6v6M5 13v6h6',
  rect: 'M4 6h16v12H4z',
  round: 'M8 6h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4z',
  ellipse: 'M12 6c5 0 8.5 2.7 8.5 6S17 18 12 18s-8.5-2.7-8.5-6S7 6 12 6z',
  polygon: 'M12 4l8 6-3 9.5H7L4 10z',
  curve: 'M4 17C8 3 15 22 20 7',
  link: 'M3.5 4.5h6v5h-6zM14.5 14.5h6v5h-6zM9.5 7H17v7.5',
  text: 'M5 7V5h14v2M12 5v14M9.5 19h5',
  balloon: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 19 15h-8l-4.5 4V15H5a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 5 5z',
  step: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM10.5 9.5L12.5 8v8',
  sticky: 'M5 4h14v10l-5 6H5zM14 20v-6h5',
  blur: 'M4 4h5v5H4zM15 4h5v5h-5zM9.5 9.5h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5z',
  redact: 'M4 8h16v8H4zM7 8v8M10 8v8M13 8v8M16 8v8',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  left: 'M4 4v16M8 7h11v4H8zM8 14h7v4H8z',
  center: 'M12 3v18M6 7h12v4H6zM8.5 14h7v4h-7z',
  right: 'M20 4v16M5 7h11v4H5zM9 14h7v4H9z',
  top: 'M4 4h16M7 8h4v11H7zM14 8h4v7h-4z',
  middle: 'M3 12h18M7 6h4v12H7zM14 8.5h4v7h-4z',
  bottom: 'M4 20h16M7 5h4v11H7zM14 9h4v7h-4z',
  across: 'M4 4v16M20 4v16M9.5 8h5v8h-5z',
  down: 'M4 4h16M4 20h16M8 9.5h8v5H8z',
  front: 'M9 9h11v11H9zM5.5 15H4V4h11v1.5',
  back: 'M4 4h11v11H4zM18.5 9H20v11H9v-1.5',
};

export const ToolIcon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={PATHS[name]} />
  </svg>
);
