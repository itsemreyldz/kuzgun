import { useRef, useState } from 'react';
import { moved } from '../../components/HomeCards';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from '../../components/icons';
import { IconButton, Switch, useDialogFocus } from '../../components/ui';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { AtmosphereSetting } from '../atmosphere/AtmospherePicker';
import { useScene } from '../atmosphere/scene';
import { ordered, type HomeModule } from './modules';
import { WallpaperPicker } from './WallpaperPicker';

/** What the page holds, in which order and before which picture. Every change shows at once. */
export function HomeEditor({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const settings = useUI((s) => s.vault?.data.settings);
  const [dragged, setDragged] = useState<number | null>(null);
  useDialogFocus(box, onClose, false);
  if (!settings) return null;
  const list = ordered(settings.home_order);
  const save = (patch: Partial<typeof settings>) => void useUI.getState().saveSettings({ ...settings, ...patch });
  const move = (from: number, to: number) => save({ home_order: moved(list, from, to).map((m) => m.id) });
  const toggle = (key: 'home_hidden' | 'home_wide', id: HomeModule, on: boolean) => save({ [key]: on ? [...settings[key].filter((x) => x !== id), id] : settings[key].filter((x) => x !== id) });

  return (
    <div ref={box} role="dialog" aria-label={tx('Sayfayı düzenle')} className="glass kz-pop fixed right-4 bottom-10 z-30 flex max-h-[calc(100vh-140px)] w-[340px] max-w-[calc(100vw-32px)] flex-col rounded-2xl">
      <header className="flex items-center justify-between py-2.5 pr-2 pl-4">
        <h2 className="text-[15px] font-semibold">{tx('Sayfayı düzenle')}</h2>
        <IconButton label={tx('Kapat')} onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </IconButton>
      </header>
      <div className="min-h-0 overflow-y-auto px-4 pb-4">
        <h3 className="kz-list-heading mb-2 text-ink-dim">{tx('Duvar kâğıdı')}</h3>
        <WallpaperPicker />
        <h3 className="kz-list-heading mt-5 mb-2 text-ink-dim">{tx('Ortam')}</h3>
        <AtmosphereSetting
          onPlay={() => {
            onClose();
            useScene.getState().build(true);
          }}
        />
        <h3 className="kz-list-heading mt-5 mb-1 text-ink-dim">{tx('Bölümler')}</h3>
        <ul>
          {list.map((m, i) => {
            const shown = !settings.home_hidden.includes(m.id);
            const wide = settings.home_wide.includes(m.id);
            return (
              <li
                key={m.id}
                draggable
                onDragStart={(e) => {
                  setDragged(i);
                  e.dataTransfer.setData('text/plain', m.id);
                }}
                onDragOver={(e) => dragged !== null && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragged !== null) move(dragged, i);
                  setDragged(null);
                }}
                onDragEnd={() => setDragged(null)}
                className={`flex items-center gap-1 ${dragged === i ? 'opacity-40' : ''}`}
              >
                <div className="min-w-0 flex-1">
                  <Switch label={tx(m.name)} checked={shown} onChange={(on) => toggle('home_hidden', m.id, !on)} />
                </div>
                {shown && !m.wide && (
                  <button type="button" aria-pressed={wide} aria-label={tx('{0}: tam genişlik', tx(m.name))} title={tx('Tam genişlik')} onClick={() => toggle('home_wide', m.id, !wide)} className="h-7 cursor-pointer rounded-md px-1.5 text-xs text-ink-dim hover:bg-wash/7 aria-pressed:text-accent">
                    {tx('Geniş')}
                  </button>
                )}
                <IconButton label={tx('{0}: yukarı', tx(m.name))} disabled={i === 0} onClick={() => move(i, i - 1)}>
                  <ChevronUpIcon width={16} height={16} />
                </IconButton>
                <IconButton label={tx('{0}: aşağı', tx(m.name))} disabled={i === list.length - 1} onClick={() => move(i, i + 1)}>
                  <ChevronDownIcon width={16} height={16} />
                </IconButton>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
