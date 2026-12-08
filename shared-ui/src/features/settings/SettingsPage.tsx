import { useState } from 'react';
import { inputClass, Switch } from '../../components/ui';
import { SearchIcon } from '../../components/icons';
import { locale, tx } from '../../lib/lang';
import type { Settings } from '../../lib/types';
import { useUI } from '../../store';
import { SECTIONS, type Row, type Section } from './sections';

const rowId = (row: Row) => (row.kind === 'custom' ? row.id : row.key);

/** The sections and rows whose words contain every word of the search. */
function matching(query: string): Section[] {
  const fold = (s: string) => s.toLocaleLowerCase(locale());
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return SECTIONS;
  return SECTIONS.map((section) => ({
    ...section,
    rows: section.rows.filter((row) => {
      const text = fold([tx(section.title), tx(row.label), row.hint ? tx(row.hint) : ''].join(' '));
      return words.every((w) => text.includes(w));
    }),
  })).filter((s) => s.rows.length);
}

function SettingRow({ row, settings }: { row: Row; settings: Settings }) {
  const set = (patch: Partial<Settings>) => void useUI.getState().saveSettings({ ...settings, ...patch });
  if (row.kind === 'custom') return <>{row.render(settings)}</>;
  if (row.kind === 'switch') {
    return (
      <Switch
        label={tx(row.label)}
        description={row.hint ? tx(row.hint) : undefined}
        checked={settings[row.key]}
        disabled={row.off?.(settings)}
        onChange={(v) => set({ [row.key]: v })}
      />
    );
  }
  const options = row.options(settings);
  return (
    <label className="flex min-h-11 items-center justify-between gap-4 py-1.5 text-[13px] font-medium">
      <span className="min-w-0">
        {tx(row.label)}
        {row.hint && <span className="block text-xs font-normal text-ink-dim">{tx(row.hint)}</span>}
      </span>
      <select
        value={settings[row.key]}
        disabled={row.off?.(settings)}
        onChange={(e) => set({ [row.key]: typeof settings[row.key] === 'number' ? Number(e.target.value) : e.target.value })}
        className={`${inputClass} !w-40 shrink-0 disabled:opacity-40`}
      >
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** `kuzgun://settings`: its own tab, with a section list, a search box and cards. */
export default function SettingsPage() {
  const settings = useUI((s) => s.vault?.data.settings);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(SECTIONS[0]!.id);
  if (!settings) return null;
  const sections = matching(query);
  const go = (id: string) => {
    setCurrent(id);
    setQuery('');
    // After the cleared search has brought every section back.
    requestAnimationFrame(() => document.getElementById(`settings-${id}`)?.scrollIntoView?.({ block: 'start' }));
  };

  return (
    <section aria-label={tx('Ayarlar')} data-testid="settings" className="flex h-full min-h-0 flex-col bg-obsidian md:flex-row">
      <nav aria-label={tx('Ayar bölümleri')} className="shrink-0 overflow-x-auto border-b border-line p-2 md:w-56 md:overflow-y-auto md:border-r md:border-b-0 md:p-3">
        <h1 className="mb-3 hidden px-2 text-lg font-semibold md:block">{tx('Ayarlar')}</h1>
        <ul className="flex gap-1 md:flex-col">
          {SECTIONS.map((s) => (
            <li key={s.id} className="shrink-0">
              <button
                type="button"
                aria-current={!query && current === s.id ? 'true' : undefined}
                onClick={() => go(s.id)}
                className="w-full cursor-pointer rounded-md px-2.5 py-1.5 text-left text-[13px] whitespace-nowrap text-ink-dim hover:bg-white/5 hover:text-ink aria-[current]:bg-white/8 aria-[current]:text-ink"
              >
                {tx(s.title)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[820px] px-4 py-4 md:px-6">
          <div className="sticky top-0 z-10 -mx-1 bg-obsidian px-1 pb-3">
            <div className="relative">
              <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-faint" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={tx('Ayarlarda ara')}
                placeholder={tx('Ayarlarda ara')}
                className="h-10 w-full rounded-lg border border-line-strong bg-surface pr-3 pl-9 text-[13px] placeholder:text-ink-faint"
              />
            </div>
          </div>
          {sections.length === 0 && <p className="py-6 text-center text-sm text-ink-dim">{tx('Aramanızla eşleşen ayar yok.')}</p>}
          {sections.map((section) => (
            <div key={section.id} id={`settings-${section.id}`} className="scroll-mt-16 pb-5">
              <h2 className="pb-1.5 text-[13px] font-semibold">{tx(section.title)}</h2>
              {section.note && <p className="pb-1.5 text-xs text-ink-dim">{tx(section.note)}</p>}
              <div className="divide-y divide-line rounded-lg border border-line bg-surface px-4 py-1">
                {section.rows.map((row) => (
                  <SettingRow key={rowId(row)} row={row} settings={settings} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
