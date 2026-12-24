import { WALLPAPERS } from './wallpapers';

const files = import.meta.glob<string>('../assets/wallpapers/*.svg', { query: '?url&no-inline', import: 'default', eager: true });
const small = import.meta.glob<string>('../assets/wallpapers/small/*.webp', { query: '?url&no-inline', import: 'default', eager: true });

/** The address of a picture for a side, or null when there is none. Only addresses are held here, never pictures. `thumb` is
 * the ready-made small copy: whole drawings are not worked out for a choice of thumbnails. */
export function pictureOf(id: string, side: 'light' | 'dark', thumb = false): string | null {
  const known = WALLPAPERS.find((w) => w.id === id);
  if (!known) return null;
  const name = known.dusk != null ? `${id}-${side === 'light' ? 'day' : 'dusk'}` : id;
  return (thumb ? small[`../assets/wallpapers/small/${name}.webp`] : files[`../assets/wallpapers/${name}.svg`]) ?? null;
}
