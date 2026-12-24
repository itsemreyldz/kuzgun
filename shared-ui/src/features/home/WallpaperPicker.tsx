import { useId, useRef, useState } from 'react';
import { PlusIcon } from '../../components/icons';
import { Button } from '../../components/ui';
import { tx } from '../../lib/lang';
import { useSide } from '../../lib/useSide';
import type { WallpaperChoice } from '../../lib/types';
import { MAX_SOURCE_BYTES, preparePicture } from '../../lib/ownPicture';
import { NO_WALLPAPER, plain, WALLPAPERS } from '../../lib/wallpapers';
import { useUI } from '../../store';
import { Range, Swatch } from '../appearance/choices';
import { Backdrop } from './Backdrop';

const LEVELS: { key: Exclude<keyof WallpaperChoice, 'id' | 'hue' | 'light'>; name: () => string; min: number; max: number; unit: string }[] = [
  { key: 'x', name: () => tx('Yatay konum'), min: 0, max: 100, unit: '%' },
  { key: 'y', name: () => tx('Dikey konum'), min: 0, max: 100, unit: '%' },
  { key: 'scale', name: () => tx('Ölçek'), min: 100, max: 300, unit: '%' },
  { key: 'brightness', name: () => tx('Parlaklık'), min: 50, max: 150, unit: '%' },
  { key: 'dim', name: () => tx('Karartma'), min: 0, max: 80, unit: '%' },
  { key: 'saturation', name: () => tx('Doygunluk'), min: 0, max: 200, unit: '%' },
  { key: 'blur', name: () => tx('Bulanıklık'), min: 0, max: 40, unit: ' px' },
];

/** Small pictures to choose from, and the light and crop of the chosen one. */
export function WallpaperPicker() {
  const theme = useUI((s) => s.vault?.data.theme);
  const own = useUI((s) => s.vault?.data.own_wallpaper);
  const group = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const side = useSide(theme?.mode ?? 'system');
  if (!theme) return null;
  const choice = theme.wallpaper;
  const set = (wallpaper: WallpaperChoice) => void useUI.getState().saveTheme({ ...theme, wallpaper });

  /** The file is redrawn here and stored encrypted; the original stays where it is. */
  const bring = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > MAX_SOURCE_BYTES) throw new Error('too large');
      const { data, hue, light } = await preparePicture(file);
      if (!(await useUI.getState().keepPicture(data))) return;
      const now = useUI.getState().vault?.data.theme ?? theme;
      await useUI.getState().saveTheme({ ...now, wallpaper: { ...NO_WALLPAPER, id: 'own', hue, light } });
    } catch {
      useUI.getState().showToast(tx('Bu resim açılamadı. JPEG, PNG veya WebP bir dosya seçin.'));
    } finally {
      setBusy(false);
    }
  };
  const list = [{ id: '', name: tx('Yok') }, ...(own ? [{ id: 'own', name: tx('Benim resmim') }] : []), ...WALLPAPERS.map((w) => ({ id: w.id, name: tx(w.name) }))];

  return (
    <div>
      <div role="radiogroup" aria-label={tx('Duvar kâğıdı')} className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2.5">
        {list.map((w) => (
          <Swatch key={w.id || 'none'} group={group} name={w.name} checked={choice.id === w.id} onPick={() => set(w.id ? { ...choice, id: w.id } : plain(choice, ''))}>
            <Backdrop choice={plain(choice, w.id)} side={side} thumb />
          </Swatch>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/bmp" aria-label={tx('Kendi resmini seç')} className="sr-only" tabIndex={-1} onChange={(e) => (void bring(e.target.files?.[0]), (e.target.value = ''))} />
        <Button variant="quiet" disabled={busy} onClick={() => input.current?.click()}>
          <PlusIcon width={14} height={14} />
          {own ? tx('Resmi değiştir') : tx('Kendi resmini seç')}
        </Button>
        {own && (
          <Button variant="quiet" onClick={() => void useUI.getState().keepPicture(null)}>
            {tx('Resmi kaldır')}
          </Button>
        )}
      </div>
      {choice.id && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] text-ink-dim">{tx('Resmi ayarla')}</summary>
          <div className="mt-1">
            {LEVELS.map(({ key, name, min, max, unit }) => (
              <Range key={key} label={name()} value={choice[key]} min={min} max={max} unit={unit} onChange={(v) => set({ ...choice, [key]: v })} />
            ))}
            <div className="flex justify-end">
              <Button variant="quiet" onClick={() => set(plain(choice, choice.id))}>
                {tx('Sıfırla')}
              </Button>
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
