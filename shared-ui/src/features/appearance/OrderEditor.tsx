import { useState } from 'react';
import { moved } from '../../components/HomeCards';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from '../../components/icons';
import { Button, IconButton, inputClass } from '../../components/ui';
import { ACTIONS, DEFAULT_RING, DEFAULT_TOOLBAR, known, type ActionId } from '../../lib/actionList';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { ActionIcon } from '../actions/run';

const LISTS = {
  toolbar: { min: 0, max: 8, preset: DEFAULT_TOOLBAR },
  ring: { min: 3, max: 8, preset: DEFAULT_RING },
};

/** The commands of the toolbar or the ring, in order. Dragging and the two arrows do the same. */
export function OrderEditor({ list, label, hint }: { list: 'toolbar' | 'ring'; label: string; hint: string }) {
  const settings = useUI((s) => s.vault?.data.settings);
  const [dragged, setDragged] = useState<number | null>(null);
  if (!settings) return null;
  const { min, max, preset } = LISTS[list];
  const ids = known(settings[list]);
  const write = (next: readonly string[]) => {
    const now = useUI.getState().vault?.data.settings;
    return now ? useUI.getState().saveSettings({ ...now, [list]: [...next] }) : Promise.resolve(false);
  };
  const save = (next: readonly ActionId[]) => {
    const before = settings[list];
    void write(next).then((ok) => ok && useUI.getState().showToast(tx('Düğmeler değişti.'), { label: tx('Geri al'), run: () => void write(before) }));
  };
  const free = (Object.keys(ACTIONS) as ActionId[]).filter((id) => !ids.includes(id) && !(list === 'ring' && id === 'ring')).sort((a, b) => tx(ACTIONS[a].name).localeCompare(tx(ACTIONS[b].name)));
  const same = ids.length === preset.length && ids.every((id, i) => id === preset[i]);

  return (
    <div className="py-3" role="group" aria-label={label}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] font-medium">{label}</p>
          <p className="mt-0.5 text-xs text-ink-dim">{hint}</p>
        </div>
        {!same && (
          <Button variant="quiet" onClick={() => save(preset)}>
            {tx('Sıfırla')}
          </Button>
        )}
      </div>
      <ol className="mt-2">
        {ids.map((id, i) => {
          const name = tx(ACTIONS[id].name);
          return (
            <li
              key={id}
              draggable
              onDragStart={(e) => {
                setDragged(i);
                e.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(e) => dragged !== null && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged !== null) save(moved(ids, dragged, i));
                setDragged(null);
              }}
              onDragEnd={() => setDragged(null)}
              className={`flex min-h-9 items-center gap-2 rounded-md px-1 text-[13px] hover:bg-wash/[0.04] ${dragged === i ? 'opacity-40' : ''}`}
            >
              <span className="shrink-0 text-ink-dim">
                <ActionIcon id={id} />
              </span>
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <IconButton label={tx('{0}: yukarı', name)} disabled={i === 0} onClick={() => save(moved(ids, i, i - 1))}>
                <ChevronUpIcon width={16} height={16} />
              </IconButton>
              <IconButton label={tx('{0}: aşağı', name)} disabled={i === ids.length - 1} onClick={() => save(moved(ids, i, i + 1))}>
                <ChevronDownIcon width={16} height={16} />
              </IconButton>
              <IconButton label={tx('{0}: çıkar', name)} disabled={ids.length <= min} onClick={() => save(ids.filter((x) => x !== id))}>
                <CloseIcon width={14} height={14} />
              </IconButton>
            </li>
          );
        })}
      </ol>
      {ids.length < max && (
        <select aria-label={tx('{0}: komut ekle', label)} value="" onChange={(e) => e.target.value && save([...ids, e.target.value as ActionId])} className={`${inputClass} mt-1 !w-64`}>
          <option value="">{tx('Komut ekle…')}</option>
          {free.map((id) => (
            <option key={id} value={id}>
              {tx(ACTIONS[id].name)}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
