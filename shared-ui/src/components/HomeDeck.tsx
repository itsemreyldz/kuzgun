// The command deck of the new tab page: the things one reaches for first, and a
// switch for each section below so the page holds only what its owner wants.

import { useState } from 'react';
import { mark, tx } from '../lib/lang';
import { useUI } from '../store';
import type { UIState } from '../store/types';
import { DownloadIcon, EditIcon, EyeOffIcon, GearIcon, KeyIcon, NoteIcon, SearchIcon } from './icons';

export type HomeModule = 'quick' | 'today' | 'note' | 'news' | 'vault';

const MODULES: [HomeModule, string][] = [
  ['quick', mark('Hızlı erişim')],
  ['today', mark('Bugün korunanlar')],
  ['note', mark('Hızlı not')],
  ['news', mark('Haber akışı')],
  ['vault', mark('Kasa özeti')],
];

const ACTIONS: [typeof KeyIcon, string, (s: UIState) => void][] = [
  [EyeOffIcon, mark('Gizli sekme'), (s) => s.newTab({ isPrivate: true })],
  [KeyIcon, mark('Parolalar'), (s) => s.setPanel('passwords')],
  [NoteIcon, mark('Notlar'), (s) => s.setPanel('records')],
  [DownloadIcon, mark('İndirmeler'), (s) => s.setPanel('downloads')],
  [SearchIcon, mark('Tüm komutlar'), (s) => s.setPalette(true)],
  [GearIcon, mark('Ayarlar'), (s) => s.openSettings()],
];

const tile =
  'kz-spot flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink-dim transition-colors duration-150 hover:bg-raised hover:text-ink';

export function HomeDeck() {
  const [editing, setEditing] = useState(false);
  const settings = useUI((s) => s.vault?.data.settings);
  const hidden = settings?.home_hidden ?? [];

  const show = (id: HomeModule, on: boolean) => {
    if (!settings) return;
    const rest = hidden.filter((h) => h !== id);
    void useUI.getState().saveSettings({ ...settings, home_hidden: on ? rest : [...rest, id] });
  };

  return (
    <div>
      <div role="group" aria-label={tx('Hızlı eylemler')} className="flex flex-wrap justify-center gap-2">
        {ACTIONS.map(([Icon, name, run]) => (
          <button key={name} type="button" className={tile} onClick={() => run(useUI.getState())}>
            <Icon width={14} height={14} aria-hidden="true" />
            {tx(name)}
          </button>
        ))}
        <button type="button" className={`${tile} ${editing ? 'border-accent text-ink' : ''}`} aria-expanded={editing} onClick={() => setEditing(!editing)}>
          <EditIcon width={14} height={14} aria-hidden="true" />
          {tx('Sayfayı düzenle')}
        </button>
      </div>
      {editing && (
        <fieldset className="kz-fade mt-3 flex flex-wrap justify-center gap-x-5 rounded-lg border border-line px-3 py-1">
          <legend className="sr-only">{tx('Gösterilecek bölümler')}</legend>
          {MODULES.map(([id, name]) => (
            <label key={id} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
              <input type="checkbox" className="h-4 w-4 accent-[var(--kz-accent)]" checked={!hidden.includes(id)} onChange={(e) => show(id, e.target.checked)} />
              {tx(name)}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
