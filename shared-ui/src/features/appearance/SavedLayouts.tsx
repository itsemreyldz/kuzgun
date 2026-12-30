import { useState } from 'react';
import { CloseIcon } from '../../components/icons';
import { Button, IconButton } from '../../components/ui';
import { tx } from '../../lib/lang';
import { keptLayout, wornLayout } from '../../lib/layouts';
import type { SavedLayout } from '../../lib/types';
import { useUI } from '../../store';

/** As many as the vault takes (`core-vault/src/migrator/moves.rs`). */
const MOST = 8;

/** Arrangements of the window under names of the user's own: bars, buttons and widths, never pages or tabs. */
export function SavedLayouts() {
  const data = useUI((s) => s.vault?.data);
  const [name, setName] = useState('');
  if (!data) return null;
  const layouts = data.settings.saved_layouts;
  const wanted = name.trim();
  const known = layouts.some((l) => l.name === wanted);
  const now = () => useUI.getState().vault?.data;
  const write = async (saved_layouts: SavedLayout[]) => {
    const settings = now()?.settings;
    return !!settings && useUI.getState().saveSettings({ ...settings, saved_layouts });
  };
  /** One step back, in what a layout holds and nothing else the user changed since. */
  const wear = async (layout: SavedLayout) => {
    const data = now();
    if (!data) return false;
    const s = useUI.getState();
    return (await s.saveSettings({ ...data.settings, ...wornLayout(layout) })) && (data.theme.density === layout.density || (await s.saveTheme({ ...data.theme, density: layout.density })));
  };
  const pick = async (layout: SavedLayout) => {
    const before = keptLayout('', data.settings, data.theme);
    if (await wear(layout)) useUI.getState().showToast(tx('“{0}” düzenine geçildi.', layout.name), { label: tx('Geri al'), run: () => void wear(before) });
  };
  const drop = async (gone: SavedLayout) => {
    if (await write(layouts.filter((l) => l !== gone))) useUI.getState().showToast(tx('“{0}” düzeni silindi.', gone.name), { label: tx('Geri al'), run: () => void write(layouts) });
  };
  return (
    <section aria-label={tx('Kendi düzenleriniz')} className="py-3">
      <h3 className="text-[13px] font-medium">{tx('Kendi düzenleriniz')}</h3>
      <p className="mb-2 mt-0.5 text-xs text-ink-dim">{tx('Çubuklar, düğmeler ve genişlikler saklanır; sayfalar ve sekmeler saklanmaz.')}</p>
      {layouts.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {layouts.map((layout) => (
            <li key={layout.name} className="flex items-center rounded-lg border border-line-strong">
              <Button variant="quiet" className="max-w-48 truncate" onClick={() => void pick(layout)}>
                {layout.name}
              </Button>
              <IconButton label={tx('“{0}” düzenini sil', layout.name)} onClick={() => void drop(layout)} className="h-7 min-w-7">
                <CloseIcon width={14} height={14} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void write([...layouts.filter((l) => l.name !== wanted), keptLayout(wanted, data.settings, data.theme)]).then((ok) => ok && setName(''));
        }}
      >
        <input
          value={name}
          maxLength={40}
          aria-label={tx('Düzenin adı')}
          placeholder={tx('Düzenin adı')}
          onChange={(e) => setName(e.target.value)}
          className="kz-field h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px]"
        />
        <Button type="submit" disabled={!wanted || (!known && layouts.length >= MOST)}>
          {known ? tx('Üzerine yaz') : tx('Bu düzeni sakla')}
        </Button>
      </form>
    </section>
  );
}
