// What each work space decides for itself: its bookmarks bar, its look, and whether
// its sign-ins stay apart from the other spaces. Everything else follows Settings.

import { Switch, inputClass } from '../../components/ui';
import { tx } from '../../lib/lang';
import { SPACES } from '../../lib/spaces';
import { ACCENT_CHOICES, withWorkspace } from '../../lib/workspaces';
import type { DarkPreset, LightPreset, ThemePreset, WorkspacePrefs } from '../../lib/types';
import { looksOf } from '../../lib/themes';
import { WALLPAPERS } from '../../lib/wallpapers';
import { useUI } from '../../store';

const NONE: WorkspacePrefs = { bookmarks_bar: null, accent: null, isolated: false };
type Bar = 'follow' | 'show' | 'hide';
const barOf = (v: boolean | null): Bar => (v === null ? 'follow' : v ? 'show' : 'hide');

/** "Follow the general choice" or one of its own. An empty text is a choice too: no picture. */
function LookSelect({ label, value, options, onChange }: { label: string; value: string | null | undefined; options: [string, string][]; onChange: (value: string | null) => void }) {
  return (
    <label className="flex min-h-10 items-center justify-between gap-4 text-[13px]">
      {label}
      <select value={value == null ? 'follow' : `=${value}`} onChange={(e) => onChange(e.target.value === 'follow' ? null : e.target.value.slice(1))} className={`${inputClass} !w-44 shrink-0`}>
        <option value="follow">{tx('Genel ayarı izle')}</option>
        {options.map(([id, name]) => (
          <option key={id} value={`=${id}`}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

const themes = (side: 'light' | 'dark', worn: ThemePreset | null | undefined): [string, string][] => looksOf(side, worn ?? 'adaptive').map(([id, name]) => [id, tx(name)]);

export function WorkspaceSettings() {
  const own = useUI((s) => !!s.vault?.data.own_wallpaper);
  const settings = useUI((s) => s.vault?.data.settings);
  if (!settings) return null;
  const pictures: [string, string][] = [['', tx('Yok')], ...(own ? [['own', tx('Benim resmim')] as [string, string]] : []), ...WALLPAPERS.map((w): [string, string] => [w.id, tx(w.name)])];
  const change = (space: string, patch: Partial<WorkspacePrefs>) => void useUI.getState().saveSettings(withWorkspace(settings, space, patch));

  return (
    <div className="flex flex-col gap-3 py-1">
      {SPACES.map((space) => {
        const mine = settings.workspaces[space.id] ?? NONE;
        return (
          <div key={space.id} role="group" aria-label={space.label} className="rounded-lg border border-line p-3">
            <h4 className="mb-1 text-[13px] font-semibold">{space.label}</h4>
            <label className="flex min-h-10 items-center justify-between gap-4 text-[13px]">
              {tx('Yer imleri çubuğu')}
              <select
                value={barOf(mine.bookmarks_bar)}
                onChange={(e) => change(space.id, { bookmarks_bar: { follow: null, show: true, hide: false }[e.target.value as Bar] })}
                className={`${inputClass} !w-44 shrink-0`}
              >
                <option value="follow">{tx('Genel ayarı izle')}</option>
                <option value="show">{tx('Göster')}</option>
                <option value="hide">{tx('Gizle')}</option>
              </select>
            </label>
            <div className="flex min-h-10 items-center justify-between gap-4 text-[13px]">
              <span id={`accent-${space.id}`}>{tx('Renk')}</span>
              <div role="radiogroup" aria-labelledby={`accent-${space.id}`} className="flex items-center gap-1.5">
                <button
                  type="button"
                  role="radio"
                  aria-checked={mine.accent === null}
                  aria-label={tx('Genel renk')}
                  title={tx('Genel renk')}
                  onClick={() => change(space.id, { accent: null })}
                  className={`h-5 min-w-9 cursor-pointer rounded-full border px-2 text-[10px] text-ink-dim ${mine.accent === null ? 'border-accent text-ink' : 'border-line hover:border-line-strong'}`}
                >
                  {tx('Genel')}
                </button>
                {ACCENT_CHOICES.map((colour) => (
                  <button
                    key={colour}
                    type="button"
                    role="radio"
                    aria-checked={mine.accent?.toUpperCase() === colour}
                    aria-label={colour}
                    onClick={() => change(space.id, { accent: colour })}
                    className={`h-6 w-6 cursor-pointer rounded-full ring-offset-2 ring-offset-surface ${mine.accent?.toUpperCase() === colour ? 'ring-2 ring-ink' : 'hover:ring-2 hover:ring-line-strong'}`}
                    style={{ background: colour }}
                  />
                ))}
              </div>
            </div>
            <LookSelect label={tx('Açık tema')} value={mine.light_preset} options={themes('light', mine.light_preset)} onChange={(v) => change(space.id, { light_preset: v as LightPreset | null })} />
            <LookSelect label={tx('Koyu tema')} value={mine.preset} options={themes('dark', mine.preset)} onChange={(v) => change(space.id, { preset: v as DarkPreset | null })} />
            <LookSelect label={tx('Duvar kâğıdı')} value={mine.wallpaper} options={pictures} onChange={(wallpaper) => change(space.id, { wallpaper })} />
            <Switch
              label={tx('Oturumlar ayrı kalsın')}
              description={tx('Bu alanda açtığınız siteler, başka alanlardaki oturumları görmez')}
              checked={mine.isolated}
              onChange={(on) => change(space.id, { isolated: on })}
            />
          </div>
        );
      })}
    </div>
  );
}
