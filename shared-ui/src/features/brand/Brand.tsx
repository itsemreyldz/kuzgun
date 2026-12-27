import paths from './paths';

/** The largest approved drawing that is not meant for a bigger size than this. */
export const markFor = (size: number) => (paths.marks.findLast(([from]) => from <= size) ?? paths.marks[0]!)[1];

/** The mark in the colour of its text. Decorative unless given a label. */
export function Emblem({ size = 32, label }: { size?: number; label?: string }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} {...naming(label)}>
      <path d={markFor(size)} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

const Letters = () => paths.letters.map(([x, d]) => <path key={x} d={d} transform={`translate(${x} 0)`} fill="currentColor" fillRule="evenodd" />);

/** The name in its own letters, so no font can change it. */
export function Wordmark({ height = 14, className }: { height?: number; className?: string }) {
  return (
    <svg viewBox="0 -2 624 104" height={height} width={height * 6} aria-hidden="true" focusable="false" className={className}>
      <Letters />
    </svg>
  );
}

/** The name of the generation beside the brand: the same word in every language, quieter than the first. */
export function Generation({ size = 17 }: { size?: number }) {
  return (
    <span aria-hidden="true" className="kz-generation font-display leading-none" style={{ fontSize: size }}>
      Lykia
    </span>
  );
}

/** Mark and name in their approved places to each other: the head of the new tab page. */
export function Lockup({ height = 40 }: { height?: number }) {
  return (
    <div role="img" aria-label="KUZGUN Lykia" className="kz-lockup flex items-center justify-center gap-3">
      <svg viewBox="0 0 378 100" height={height} width={height * 3.78} aria-hidden="true" focusable="false">
        <path d={markFor(height)} fill="currentColor" fillRule="evenodd" />
        <g transform="translate(110 27) scale(0.42)">
          <Letters />
        </g>
      </svg>
      <Generation />
    </div>
  );
}

function naming(label?: string) {
  return label ? ({ role: 'img', 'aria-label': label } as const) : ({ 'aria-hidden': true, focusable: 'false' } as const);
}
