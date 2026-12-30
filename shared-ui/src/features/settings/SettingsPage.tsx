import { useEffect, useMemo, useRef } from 'react';
import { inputClass, Switch } from '../../components/ui';
import { DownloadIcon, SearchIcon, PaletteIcon, ShieldIcon, GlobeIcon, ActivityIcon, SyncIcon, GridIcon, LockIcon, ClockIcon, GearIcon, RefreshIcon, SplitIcon, StarIcon } from '../../components/icons';
import { tx } from '../../lib/lang';
import type { Settings } from '../../lib/types';
import { useUI } from '../../store';
import { makeMatcher } from '../../lib/suggest';
import { showRow, useKept, useReturn } from '../../lib/places';
import { SECTIONS as ALL, type Row, type Section } from './sections';

const sectionIcons: Record<string, typeof SearchIcon> = {
  look: PaletteIcon, layout: SplitIcon, privacy: ShieldIcon, search: SearchIcon, browsing: GlobeIcon,
  speed: ActivityIcon, network: SyncIcon, workspaces: GridIcon, vault: LockIcon,
  downloads: DownloadIcon, updates: RefreshIcon, snoozed: ClockIcon, app: GearIcon, about: StarIcon,
};

function SectionIcon({ id }: { id: string }) {
  const Icon = sectionIcons[id] ?? GearIcon;
  return <Icon aria-hidden="true" width={16} height={16} />;
}

/** What a guest cannot change: the owner's vault and the program itself. */
const OWNERS = ['vault', 'updates', 'snoozed', 'app'];
const OWNERS_ROWS = ['usage', 'code', 'guest', 'launcher', 'atlock'];

export const rowId = (row: Row) => (row.kind === 'custom' ? row.id : row.key);

export function sectionsFor(guest: boolean): Section[] {
  if (!guest) return ALL;
  return ALL.filter((s) => !OWNERS.includes(s.id)).map((s) => ({
    ...s,
    groups: s.groups.map((g) => ({ ...g, rows: g.rows.filter((r) => !OWNERS_ROWS.includes(rowId(r))) })).filter((g) => g.rows.length),
  }));
}

/** The sections, groups and rows whose words contain every word of the search. */
function matching(SECTIONS: Section[], query: string): Section[] {
  const wanted = makeMatcher(query);
  return SECTIONS.map((section) => ({
    ...section,
    groups: section.groups
      .map((group) => ({
        ...group,
        rows: group.rows.filter((row) => {
          return wanted(tx(section.title), group.title ? tx(group.title) : '', tx(row.label), row.hint ? tx(row.hint) : '');
        }),
      }))
      .filter((group) => group.rows.length),
  })).filter((s) => s.groups.length);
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
    <label className="kz-setting flex min-h-[52px] items-center justify-between gap-5 py-2.5 text-[13px] font-medium">
      <span className="min-w-0">
        {tx(row.label)}
        {row.hint && <span className="block text-xs font-normal text-ink-dim">{tx(row.hint)}</span>}
      </span>
      <select
        value={settings[row.key]}
        disabled={row.off?.(settings)}
        onChange={(e) => set({ [row.key]: typeof settings[row.key] === 'number' ? Number(e.target.value) : e.target.value })}
        className={`${inputClass} !w-44 shrink-0 disabled:opacity-40`}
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

/** `kuzgun://settings`: its own tab. One section at a time; the search looks through all of them. */
export default function SettingsPage() {
  const settings = useUI((s) => s.vault?.data.settings);
  const guest = useUI((s) => !!s.info?.guest);
  const SECTIONS = useMemo(() => sectionsFor(guest), [guest]);
  const [query, setQuery] = useKept('settings', 'query', '');
  const asked = useUI((s) => s.settingsSection);
  const askedRow = useUI((s) => s.settingsRow);
  const [current, setCurrent] = useKept('settings', 'section', asked ?? SECTIONS[0]!.id);
  const body = useRef<HTMLDivElement>(null);
  useReturn('settings', body);
  // Whoever sent the user here named the section; from then on it is theirs to leave.
  useEffect(() => {
    if (!asked) return;
    setCurrent(asked);
    setQuery('');
    useUI.setState({ settingsSection: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  // One row was asked for by name: it is shown once its section is on screen.
  useEffect(() => {
    if (!askedRow || asked) return;
    const row = body.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(askedRow)}"]`);
    useUI.setState({ settingsRow: null });
    if (row) showRow(row, 0, 'center');
  }, [asked, askedRow]);
  if (!settings) return null;
  const searching = !!query.trim();
  const sections = searching ? matching(SECTIONS, query) : SECTIONS.filter((s) => s.id === current);
  const go = (id: string) => {
    setCurrent(id);
    setQuery('');
    if (body.current) body.current.scrollTop = 0;
  };

  return (
    <section aria-label={tx('Ayarlar')} data-testid="settings" className="flex h-full min-h-0 flex-col bg-obsidian md:flex-row">
      <nav aria-label={tx('Ayar bölümleri')} className="kz-settings-nav shrink-0 overflow-x-auto border-b border-line p-2 md:w-60 md:overflow-y-auto md:border-b-0 md:py-6 md:pr-2 md:pl-5">
        <h1 className="mb-4 hidden px-3 text-[22px] font-semibold md:block">{tx('Ayarlar')}</h1>
        <ul className="flex gap-0.5 md:flex-col">
          {SECTIONS.map((s) => (
            <li key={s.id} className="shrink-0">
              <button
                type="button"
                aria-current={!searching && current === s.id ? 'true' : undefined}
                onClick={() => go(s.id)}
                className="flex w-full cursor-pointer items-center gap-2.5 kz-menu-row rounded-lg px-3 py-2 text-left text-[13px] whitespace-nowrap text-ink-dim hover:bg-wash/5 hover:text-ink aria-[current]:bg-wash/8 aria-[current]:font-semibold aria-[current]:text-ink"
              >
                <SectionIcon id={s.id} />{tx(s.title)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
        <div className="w-full max-w-[760px] px-4 py-4 md:px-8 md:py-6">
          <div className="sticky top-0 z-10 -mx-1 bg-obsidian px-1 pb-3">
            <div className="relative">
              <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint" width={16} height={16} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={tx('Ayarlarda ara')}
                placeholder={tx('Ayarlarda ara')}
                className="kz-field kz-tray h-10 w-full rounded-xl pr-3 pl-10 text-[13px] placeholder:text-ink-faint"
              />
            </div>
          </div>
          {sections.length === 0 && <p className="py-6 text-center text-sm text-ink-dim">{tx('Aramanızla eşleşen ayar yok.')}</p>}
          {sections.map((section) => (
            <div key={section.id} id={`settings-${section.id}`} className="pt-1 pb-6">
              <h2 className="kz-section-title px-1 pb-2.5">{tx(section.title)}</h2>
              {section.note && <p className="-mt-1.5 px-1 pb-2.5 text-xs text-ink-dim">{tx(section.note)}</p>}
              {section.groups.map((group) => (
                <div key={rowId(group.rows[0]!)} className="mb-5">
                  {group.title && <h3 className="kz-list-heading px-1 pb-1.5 text-ink-dim">{tx(group.title)}</h3>}
                  <div className="kz-preferences kz-tray divide-y divide-line px-4">
                    {group.rows.map((row) => (
                      <div key={rowId(row)} data-row={rowId(row)}>
                        <SettingRow row={row} settings={settings} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
