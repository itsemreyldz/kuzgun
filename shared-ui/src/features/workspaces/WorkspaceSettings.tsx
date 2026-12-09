// What each work space decides for itself: its bookmarks bar, its colour, and whether
// its sign-ins stay apart from the other spaces. Everything else follows Settings.

import { Switch, inputClass } from '../../components/ui';
import { tx } from '../../lib/lang';
import { SPACES } from '../../lib/spaces';
import { ACCENT_CHOICES, withWorkspace } from '../../lib/workspaces';
import type { WorkspacePrefs } from '../../lib/types';
import { useUI } from '../../store';

const NONE: WorkspacePrefs = { bookmarks_bar: null, accent: null, isolated: false };
type Bar = 'follow' | 'show' | 'hide';
const barOf = (v: boolean | null): Bar => (v === null ? 'follow' : v ? 'show' : 'hide');

export function WorkspaceSettings() {
  const settings = useUI((s) => s.vault?.data.settings);
  if (!settings) return null;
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
                    className={`h-5 w-5 cursor-pointer rounded-full ring-offset-2 ring-offset-surface ${mine.accent?.toUpperCase() === colour ? 'ring-2 ring-ink' : 'hover:ring-2 hover:ring-line-strong'}`}
                    style={{ background: colour }}
                  />
                ))}
              </div>
            </div>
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
