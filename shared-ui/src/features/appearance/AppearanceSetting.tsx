import { Button } from '../../components/ui';
import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { WallpaperPicker } from '../home/WallpaperPicker';
import { AtmosphereSetting } from '../atmosphere/AtmospherePicker';
import { LookControls } from './LookControls';

/** The look, changed in place: every choice shows at once and is kept. */
export function AppearanceSetting() {
  const theme = useUI((s) => s.vault?.data.theme);
  if (!theme) return null;
  return (
    <div className="divide-y divide-line">
      <LookControls theme={theme} onChange={(next) => void useUI.getState().saveTheme(next)} />
      <div className="kz-setting flex min-h-[52px] items-center justify-between gap-5 py-2 text-[13px] font-medium">
        <span>
          {tx('Tema Stüdyosu')}
          <span className="block text-xs font-normal text-ink-dim">{tx('Renk kodu, saydamlık ve site rengi; kaydetmeden deneyin')}</span>
        </span>
        <Button onClick={() => useUI.getState().setThemeOpen(true)}>{tx('Stüdyoyu aç')}</Button>
      </div>
    </div>
  );
}

export function WallpaperSetting() {
  return (
    <div className="py-3">
      <p className="mb-2 text-[13px] font-medium">{tx('Yeni sekmenin duvar kâğıdı')}</p>
      <WallpaperPicker />
    </div>
  );
}

export function SceneSetting() {
  return (
    <div className="py-3">
      <p className="mb-2 text-[13px] font-medium">{tx('Yeni sekmenin ortamı')}</p>
      <AtmosphereSetting />
    </div>
  );
}
