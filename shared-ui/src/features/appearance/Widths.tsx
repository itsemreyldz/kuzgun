import { Button } from '../../components/ui';
import { DEFAULT_RING, DEFAULT_TOOLBAR } from '../../lib/actionList';
import { tx } from '../../lib/lang';
import { LAYOUTS } from '../../lib/layouts';
import { DEFAULT_THEME } from '../../lib/theme';
import { useUI } from '../../store';
import { Range } from './choices';

/** The same limits as core-vault/src/migrator/settings.rs. */
export function Widths() {
  const settings = useUI((s) => s.vault?.data.settings);
  if (!settings) return null;
  const save = (patch: Partial<typeof settings>) => void useUI.getState().saveSettings({ ...settings, ...patch });
  return (
    <div className="divide-y divide-line">
      <Range label={tx('Sekme eni')} value={settings.tab_width} min={120} max={320} step={8} unit=" px" onChange={(tab_width) => save({ tab_width })} />
      <Range label={tx('Dikey sekme çubuğunun eni')} value={settings.rail_width} min={160} max={400} step={8} unit=" px" onChange={(rail_width) => save({ rail_width })} />
      <Range label={tx('Yan panelin eni')} value={settings.panel_width} min={320} max={640} step={8} unit=" px" onChange={(panel_width) => save({ panel_width })} />
    </div>
  );
}

/** Back to how KUZGUN comes, for everything about the look and the layout; nothing else is touched. */
export function ResetLook() {
  const reset = async () => {
    const s = useUI.getState();
    if (!s.vault) return;
    const { settings, theme } = s.vault.data;
    const balanced = LAYOUTS.find((l) => l.id === 'balanced')!;
    const put = async (nextSettings: typeof settings, nextTheme: typeof theme) => (await s.saveSettings(nextSettings)) && (await s.saveTheme(nextTheme));
    const plain = { ...settings, ...balanced.bars, toolbar: [...DEFAULT_TOOLBAR], ring: [...DEFAULT_RING], tab_width: 208, rail_width: 224, panel_width: 400, home_hidden: ['clock', 'actions', 'recent', 'reading', 'spaces', 'note', 'today', 'news', 'vault'], home_order: [], home_wide: [], high_contrast: false };
    if (!(await put(plain, DEFAULT_THEME))) return;
    s.showToast(tx('Görünüm ve düzen ilk haline döndü.'), { label: tx('Geri al'), run: () => void put(settings, theme) });
  };
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-5 py-2 text-[13px] font-medium">
      <span>
        {tx('İlk görünüme dön')}
        <span className="block text-xs font-normal text-ink-dim">{tx('Tema, düzen, düğmeler ve yeni sekme; verileriniz ve diğer ayarlar kalır')}</span>
      </span>
      <Button onClick={() => void reset()}>{tx('Sıfırla')}</Button>
    </div>
  );
}
