import type { CSSProperties } from 'react';
import type { WallpaperChoice } from '../../lib/types';
import { useOwnPicture } from '../../lib/ownPicture';
import { pictureOf } from '../../lib/wallpaperFiles';
import { useUI } from '../../store';

/**
 * The chosen picture, with the user's own light and crop. Nothing is loaded while none is chosen. `thumb` shows the small copy.
 * `still` keeps the picture as wide as the window, on a layer of its own, when a panel opens beside it: drawn again for that, it
 * held the panel up for a tenth of a second.
 */
export function Backdrop({ choice, side, thumb = false, still = false }: { choice: WallpaperChoice; side: 'light' | 'dark'; thumb?: boolean; still?: boolean }) {
  const own = useUI((s) => (choice.id === 'own' ? s.vault?.data.own_wallpaper?.id : null));
  const stored = useOwnPicture(own);
  const url = choice.id === 'own' ? stored : pictureOf(choice.id, side, thumb);
  if (!url) return null;
  // Worked out beside the drawing of the frame, not in it: a dozen of them come into view at once.
  if (thumb && choice.id !== 'own')
    return (
      <div aria-hidden="true" data-testid="backdrop" className="pointer-events-none absolute inset-0 overflow-hidden">
        <img src={url} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" />
      </div>
    );
  const { x, y, scale, brightness, saturation, blur, dim } = choice;
  const filters = [brightness !== 100 && `brightness(${brightness}%)`, saturation !== 100 && `saturate(${saturation}%)`, blur > 0 && `blur(${blur}px)`].filter(Boolean).join(' ');
  const picture: CSSProperties = {
    backgroundImage: `url("${url}")`,
    backgroundPosition: `${x}% ${y}%`,
    transformOrigin: `${x}% ${y}%`,
    // A blurred picture grows a little, so its soft edge stays outside the window.
    transform: scale > 100 || blur > 0 ? `scale(${(scale / 100) * (blur > 0 ? 1.06 : 1)})` : undefined,
    filter: filters || undefined,
  };
  return (
    <div aria-hidden="true" data-testid="backdrop" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={`absolute inset-y-0 left-0 bg-cover ${still ? 'w-screen will-change-transform' : 'right-0'}`} style={picture} />
      {dim > 0 && <div className="absolute inset-0 bg-black" style={{ opacity: dim / 100 }} />}
    </div>
  );
}
