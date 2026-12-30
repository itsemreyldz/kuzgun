import { Button } from '../../components/ui';
import { tx } from '../../lib/lang';
import { DEFAULT_THEME } from '../../lib/theme';
import type { Theme } from '../../lib/types';
import { NO_WALLPAPER } from '../../lib/wallpapers';
import { Backdrop } from '../home/Backdrop';

const PICTURE = { ...NO_WALLPAPER, id: 'horizon' };

/** One ready example: night and dawn as a pair. It fills the draft like any other choice; nothing is kept until it is saved. */
export function HorizonLook({ draft, side, onPick }: { draft: Theme; side: 'light' | 'dark'; onPick: (theme: Theme) => void }) {
  const worn = draft.wallpaper.id === 'horizon';
  const wear = () => onPick({ ...draft, wallpaper: PICTURE, preset: 'midnight', light_preset: 'lavender', accent_auto: true });
  const back = () => onPick({ ...draft, wallpaper: DEFAULT_THEME.wallpaper, preset: DEFAULT_THEME.preset, light_preset: DEFAULT_THEME.light_preset, accent_auto: true });
  return (
    <section aria-label={tx('Ufuk')} className="flex flex-wrap items-center gap-3 py-3">
      <span className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg border border-line-strong">
        <Backdrop choice={PICTURE} side={side} thumb />
      </span>
      <span className="min-w-40 flex-1">
        <span className="block text-[13px] font-medium">{tx('Ufuk')}</span>
        <span className="block text-xs text-ink-dim">{tx('Koyuda gece laciverti, açıkta leylak: tek bir ışık çizgisi ve kaya gölgeleri.')}</span>
      </span>
      <Button variant="quiet" onClick={worn ? back : wear}>
        {worn ? tx('Lykia görünümüne dön') : tx('Örneği dene')}
      </Button>
    </section>
  );
}
