// Settings → the shortcut map: press "change", then the new keys.

import { useState, type KeyboardEvent } from 'react';
import { tx } from '../../lib/lang';
import { makeMatcher } from '../../lib/suggest';
import { SHORTCUTS, SINGLE, comboName, comboOf, comboOk, launcherKeys, singleKeys } from '../../lib/shortcuts';
import { Button } from '../../components/ui';
import { useUI } from '../../store';

interface Row {
  action: string;
  label: string;
  keys: string;
  changed: boolean;
}

/** Shortcuts with their keys and the button that records new ones. `plain`: no heading of its own. */
export function Rows({ rows, name, plain, onKey, onReset }: { rows: Row[]; name: string; plain?: boolean; onKey: (action: string, e: KeyboardEvent) => string | null; onReset: (action: string) => void }) {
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
      {!plain && <h4 className="telemetry mt-3 text-ink-faint">{name}</h4>}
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
  const [query, setQuery] = useState('');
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
    if (settings.launcher && launcherKeys(chosen) === combo) return taken('Hızlı çubuk');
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

  const matches = makeMatcher(query.trim());
  const wanted = (rows: Row[]) => (query.trim() ? rows.filter((r) => matches(r.label, r.keys)) : rows);
  const shortcuts = wanted(SHORTCUTS.map(([action, , label]) => ({ action, label: tx(label), keys: comboName(comboFor(action)), changed: action in chosen })));
  const alone = settings.keyboard_mode ? wanted(SINGLE.map(([action, , label]) => ({ action, label: tx(label), keys: singleFor(action).toUpperCase(), changed: action in singles }))) : [];
  // The quick bar has a setting of its own; its key stays.
  const ownKeys = Object.keys(chosen).some((a) => a !== 'launcher') || Object.keys(singles).length > 0;
  const resetAll = async () => {
    const before = { shortcuts: chosen, single_keys: singles };
    await useUI.getState().saveSettings({ ...settings, shortcuts: chosen.launcher ? { launcher: chosen.launcher } : {}, single_keys: {} });
    useUI.getState().showToast(tx('Kısayollar varsayılana döndü.'), {
      label: tx('Geri al'),
      run: () => {
        const now = useUI.getState().vault?.data.settings;
        if (now) void useUI.getState().saveSettings({ ...now, ...before });
      },
    });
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
          <div className="mt-2 flex items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={tx('Kısayol veya işlem ara')}
              placeholder={tx('Kısayol veya işlem ara')}
              className="kz-field h-9 min-w-0 flex-1 rounded-lg px-3 text-[13px] placeholder:text-ink-faint"
            />
            {ownKeys && (
              <Button variant="quiet" onClick={() => void resetAll()}>
                {tx('Tümünü varsayılana döndür')}
              </Button>
            )}
          </div>
          {shortcuts.length + alone.length === 0 && <p className="py-4 text-center text-xs text-ink-dim">{tx('Eşleşen sonuç yok.')}</p>}
          {shortcuts.length > 0 && <Rows
            name={tx('Kısayollar')}
            rows={shortcuts}
            onKey={shortcut}
            onReset={(action) => save({ shortcuts: without(chosen, action) })}
          />}
          {alone.length > 0 && (
            <Rows
              name={tx('Tek tuşlar')}
              rows={alone}
              onKey={single}
              onReset={(action) => save({ single_keys: without(singles, action) })}
            />
          )}
        </>
      )}
    </div>
  );
}
