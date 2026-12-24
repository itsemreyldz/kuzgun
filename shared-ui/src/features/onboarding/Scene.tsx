// What the first run stands on: the coast of Lykia, and on the look step a small browser that wears
// every choice. Pictures only; the choices themselves carry the words.

import type { Settings, Theme, WallpaperChoice } from '../../lib/types';
import { useSide } from '../../lib/useSide';
import { inkOver, NO_WALLPAPER, shownPicture } from '../../lib/wallpapers';
import { Backdrop } from '../home/Backdrop';
import { Emblem } from '../brand/Brand';
import { layoutOf } from './steps';

const TABS = [48, 36, 42];
export const COAST: WallpaperChoice = { ...NO_WALLPAPER, id: 'lykia' };

function Tab({ open, width }: { open: boolean; width: number | string }) {
  return (
    <span className={`flex h-5 shrink-0 items-center gap-1.5 rounded-md px-1.5 ${open ? 'bg-surface' : ''}`} style={{ width }}>
      <span className={`h-2 w-2 shrink-0 rounded-sm ${open ? 'bg-accent' : 'bg-ink-faint/50'}`} />
      <span className="h-1 flex-1 rounded-full bg-ink-dim/45" />
    </span>
  );
}

export function SmallBrowser({ settings, theme }: { settings: Settings; theme: Theme }) {
  const layout = layoutOf(settings);
  const side = useSide(theme.mode);
  const picture = shownPicture(theme.wallpaper);
  const over = picture && inkOver(picture, side);
  const ink = over ? (over === 'dark' ? '#15181C' : '#F4F5F7') : undefined;
  const tabs = TABS.map((w, i) => <Tab key={w} open={i === 0} width={layout === 'side' ? '100%' : layout === 'one' ? 52 : 84} />);
  const address = <span className="flex h-5 min-w-0 flex-1 items-center rounded-full bg-raised px-2.5"><span className="h-1 w-2/5 rounded-full bg-ink-dim/45" /></span>;
  return (
    <div aria-hidden="true" data-testid="small-browser" data-layout={layout} className="sticky top-0 hidden aspect-[4/3] w-full flex-col self-start min-[860px]:flex overflow-hidden rounded-xl border border-line-strong bg-obsidian">
      {layout === 'top' && <div className="flex gap-1 px-2 pt-2">{tabs}</div>}
      <div className={`flex items-center gap-1.5 px-2 py-1.5 ${layout === 'top' ? 'bg-surface' : ''}`}>
        {layout === 'one' && <span className="flex flex-1 gap-1 overflow-hidden">{tabs.slice(0, 2)}</span>}
        {address}
        {layout === 'one' && <span className="flex-1" />}
      </div>
      <div className="flex min-h-0 flex-1">
        {layout === 'side' && <div className="flex w-[27%] flex-col gap-1 p-1.5">{tabs}</div>}
        <div className="relative flex-1 overflow-hidden border-t border-line bg-obsidian">
          {picture && <Backdrop choice={picture} side={side} />}
          <div className="relative flex h-full flex-col items-center justify-center gap-3 pb-4" style={{ color: ink }}>
            <Emblem size={30} />
            <span className="flex h-6 w-3/5 items-center gap-2 rounded-full border border-line bg-surface px-2.5">
              <span className="h-2 w-2 rounded-full bg-accent" />
              <span className="h-1 w-1/3 rounded-full bg-ink-dim/45" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The coast behind the whole window: by day in the light look, at dusk in the dark one. */
export function Scene({ side }: { side: 'light' | 'dark' }) {
  return <Backdrop choice={COAST} side={side} />;
}
