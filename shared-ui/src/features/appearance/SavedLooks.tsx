import { useState } from 'react';
import { CloseIcon } from '../../components/icons';
import { Button, IconButton } from '../../components/ui';
import { tx } from '../../lib/lang';
import type { SavedLook, Theme } from '../../lib/types';
import { useUI } from '../../store';

/** As many as the vault takes (`core-vault/src/migrator/moves.rs`). */
const MOST = 8;

/** Looks kept by name. Choosing one only fills the draft; the look on screen is kept when the user saves it. */
export function SavedLooks({ draft, valid, onPick }: { draft: Theme; valid: boolean; onPick: (theme: Theme) => void }) {
  const looks = useUI((s) => s.vault?.data.settings.saved_looks) ?? [];
  const [name, setName] = useState('');
  const wanted = name.trim();
  const known = looks.some((l) => l.name === wanted);
  const write = (saved_looks: SavedLook[]) => {
    const settings = useUI.getState().vault?.data.settings;
    return settings ? useUI.getState().saveSettings({ ...settings, saved_looks }) : Promise.resolve();
  };
  const keep = async () => {
    await write([...looks.filter((l) => l.name !== wanted), { name: wanted, theme: draft }]);
    setName('');
  };
  const drop = async (gone: SavedLook) => {
    await write(looks.filter((l) => l !== gone));
    useUI.getState().showToast(tx('“{0}” görünümü silindi.', gone.name), { label: tx('Geri al'), run: () => void write(looks) });
  };
  return (
    <section aria-label={tx('Kendi görünümleriniz')} className="py-3">
      <h3 className="mb-2 text-[13px] font-medium">{tx('Kendi görünümleriniz')}</h3>
      {looks.length > 0 && (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {looks.map((look) => (
            <li key={look.name} className="flex items-center rounded-lg border border-line-strong">
              <Button variant="quiet" className="max-w-48 truncate" onClick={() => onPick(look.theme)}>
                {look.name}
              </Button>
              <IconButton label={tx('“{0}” görünümünü sil', look.name)} onClick={() => void drop(look)} className="h-7 min-w-7">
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
          void keep();
        }}
      >
        <input
          value={name}
          maxLength={40}
          aria-label={tx('Görünümün adı')}
          placeholder={tx('Görünümün adı')}
          onChange={(e) => setName(e.target.value)}
          className="kz-field h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px]"
        />
        <Button type="submit" disabled={!wanted || !valid || (!known && looks.length >= MOST)}>
          {known ? tx('Üzerine yaz') : tx('Bu görünümü sakla')}
        </Button>
      </form>
      {!known && looks.length >= MOST && <p className="mt-1.5 text-xs text-ink-dim">{tx('En çok {0} görünüm saklanır.', MOST)}</p>}
    </section>
  );
}
