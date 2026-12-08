// Settings → the shortcut map: press "change", then the new keys.

import { useState, type KeyboardEvent } from 'react';
import { tx } from '../../lib/lang';
import { SHORTCUTS, SINGLE, comboOf, comboOk, singleKeys } from '../../lib/shortcuts';
import { Button } from '../../components/ui';
import { useUI } from '../../store';

const shown = (combo: string) =>
  combo
    .split('+')
    .map((part) => (part.length === 1 || /^f\d+$/.test(part) ? part.toUpperCase() : part[0]!.toUpperCase() + part.slice(1)))
    .join('+');

interface Row {
  action: string;
  label: string;
  keys: string;
  changed: boolean;
}

function Rows({ rows, name, onKey, onReset }: { rows: Row[]; name: string; onKey: (action: string, e: KeyboardEvent) => string | null; onReset: (action: string) => void }) {
  const [waiting, setWaiting] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const record = (action: string, e: KeyboardEvent) => {
    if (e.key === 'Tab' && !e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') return setWaiting(null);
    if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return;
    const refused = onKey(action, e);
    setProblem(refused ?? '');
    if (!refused) setWaiting(null);
  };
  return (
    <section aria-label={name}>
      <h4 className="telemetry mt-3 text-ink-faint">{name}</h4>
      <ul>
        {rows.map((row) => (
          <li key={row.action} className="flex min-h-9 items-center gap-3 text-[13px]">
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            <kbd className="rounded border border-line px-1.5 font-mono text-[11px]">{row.keys || '—'}</kbd>
            {waiting === row.action ? (
              <span data-keycapture className="contents">
                <button
                  type="button"
                  autoFocus
                  onKeyDown={(e) => record(row.action, e)}
                  onBlur={() => setWaiting(null)}
                  className="h-8 cursor-pointer rounded-md border border-accent px-2 text-xs"
                >
                  {tx('Tuşa basın (Esc: vazgeç)')}
                </button>
              </span>
            ) : (
              <Button
                variant="quiet"
                aria-label={tx('{0} tuşunu değiştir', row.label)}
                onClick={() => {
                  setProblem('');
                  setWaiting(row.action);
                }}
              >
                {tx('Değiştir')}
              </Button>
            )}
            {row.changed && (
              <Button variant="quiet" aria-label={tx('{0} varsayılana dönsün', row.label)} onClick={() => onReset(row.action)}>
                {tx('Varsayılan')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {problem && (
        <p role="alert" className="text-xs text-danger-ink">
          {problem}
        </p>
      )}
    </section>
  );
}

export function KeyMap() {
  const settings = useUI((s) => s.vault?.data.settings);
  const [open, setOpen] = useState(false);
  if (!settings) return null;
  const chosen = settings.shortcuts ?? {};
  const singles = settings.single_keys ?? {};
  const save = (patch: Partial<typeof settings>) => void useUI.getState().saveSettings({ ...settings, ...patch });
  const without = (map: Record<string, string>, action: string) => Object.fromEntries(Object.entries(map).filter(([a]) => a !== action));

  const comboFor = (action: string) => chosen[action] ?? SHORTCUTS.find(([a]) => a === action)![1];
  const keyOf = singleKeys(singles);
  const singleFor = (action: string) => Object.keys(keyOf).find((k) => keyOf[k] === action) ?? '';
  const taken = (by: string) => tx('Bu tuş “{0}” için kullanılıyor.', tx(by));

  const shortcut = (action: string, e: KeyboardEvent): string | null => {
    const combo = comboOf(e);
    if (!combo || !comboOk(combo)) return tx('Ctrl veya Alt ile birlikte (ya da F tuşu) basın; kopyalama gibi düzenleme tuşları verilemez.');
    const other = SHORTCUTS.find(([a]) => a !== action && comboFor(a) === combo);
    if (other) return taken(other[2]);
    save({ shortcuts: { ...chosen, [action]: combo } });
    return null;
  };
  const single = (action: string, e: KeyboardEvent): string | null => {
    const key = e.key.toLowerCase();
    if (!/^[a-z0-9]$/.test(key) || e.ctrlKey || e.altKey || e.metaKey) return tx('Tek bir harf veya rakama basın.');
    const other = SINGLE.find(([a]) => a !== action && singleFor(a) === key);
    if (other) return taken(other[2]);
    save({ single_keys: { ...singles, [action]: key } });
    return null;
  };

  return (
    <div className="py-2">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-[13px]">{tx('Kısayol haritası')}</span>
        <Button aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? tx('Gizle') : tx('Düzenle')}
        </Button>
      </div>
      {open && (
        <>
          <Rows
            name={tx('Kısayollar')}
            rows={SHORTCUTS.map(([action, , label]) => ({ action, label: tx(label), keys: shown(comboFor(action)), changed: action in chosen }))}
            onKey={shortcut}
            onReset={(action) => save({ shortcuts: without(chosen, action) })}
          />
          {settings.keyboard_mode && (
            <Rows
              name={tx('Tek tuşlar')}
              rows={SINGLE.map(([action, , label]) => ({ action, label: tx(label), keys: singleFor(action).toUpperCase(), changed: action in singles }))}
              onKey={single}
              onReset={(action) => save({ single_keys: without(singles, action) })}
            />
          )}
        </>
      )}
    </div>
  );
}
