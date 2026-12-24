import { tx } from '../../lib/lang';
import paths from './paths';

const GLYPHS: Record<string, string> = paths.glyphs;
const ADVANCE = 13;

/** The raven in the colour of its text. Small sizes get their own drawing. Decorative unless given a label. */
export function Emblem({ size = 32, label }: { size?: number; label?: string }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} {...naming(label)}>
      <path d={size < 32 ? paths.small : paths.raven} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

/** The raven inside a lens: KUZGUN Search. */
export function SearchEmblem({ size = 32, label }: { size?: number; label?: string }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} {...naming(label)}>
      <path d={paths.lens} fill="none" strokeWidth="3" strokeLinecap="square" className="stroke-accent" />
      <g transform="translate(10.5 10) scale(0.54)">
        <path d={paths.small} fill="currentColor" fillRule="evenodd" />
      </g>
    </svg>
  );
}

/** A word drawn from our own letters, so no font can change it. */
export function Wordmark({ word = 'KUZGUN', height = 14, className }: { word?: string; height?: number; className?: string }) {
  const width = word.length * ADVANCE - 3;
  return (
    <svg viewBox={`-1 -1 ${width + 2} 16`} height={height} width={(height * (width + 2)) / 16} aria-hidden="true" focusable="false" className={className}>
      {[...word].map((letter, i) => (
        <path key={i} d={GLYPHS[letter]} transform={`translate(${i * ADVANCE} 0)`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="butt" strokeLinejoin="round" />
      ))}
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

/** Emblem and name together: the head of the new tab page. */
export function Lockup({ search = false, turkish = true }: { search?: boolean; turkish?: boolean }) {
  return (
    <div role="img" aria-label={search ? tx('KUZGUN Arama') : 'KUZGUN Lykia'} className="kz-lockup flex items-center justify-center gap-3">
      {search ? <SearchEmblem size={36} /> : <Emblem size={36} />}
      <div className="flex items-center gap-2.5">
        <Wordmark height={15} />
        {!search && <Generation />}
        {search && <Wordmark word={turkish ? 'ARAMA' : 'SEARCH'} height={15} className="text-ink-faint" />}
      </div>
    </div>
  );
}

function naming(label?: string) {
  return label ? ({ role: 'img', 'aria-label': label } as const) : ({ 'aria-hidden': true, focusable: 'false' } as const);
}
