// The quick bar: its switch, its keys, and the truth when another program holds them.

import { useEffect, useState, type KeyboardEvent } from 'react';
import { Rows } from '../features/keyboard/KeyMap';
import { bridge } from '../lib/bridge';
import { tx } from '../lib/lang';
import { LAUNCHER, SHORTCUTS, comboName, launcherComboOf, launcherKeys, launcherOk } from '../lib/shortcuts';
import { useUI } from '../store';
import { Button, Switch } from './ui';

export function LauncherSetting() {
  const settings = useUI((s) => s.vault?.data.settings);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof bridge.launcherStatus>> | null>(null);
  const on = settings?.launcher === true;

  useEffect(() => {
    if (on) void bridge.launcherStatus().then(setStatus, () => {});
  }, [on]);

  if (!settings) return null;
  const chosen = settings.shortcuts ?? {};
  const keys = launcherKeys(chosen);

  const save = (patch: Partial<typeof settings>) => {
    setStatus(null);
    void useUI
      .getState()
      .saveSettings({ ...settings, ...patch })
      .then(() => bridge.launcherStatus())
      .then(setStatus, () => {});
  };
  const change = (combo: string) => save({ shortcuts: { ...chosen, [LAUNCHER]: combo } });
  const record = (_: string, e: KeyboardEvent): string | null => {
    const combo = launcherComboOf(e);
    if (!combo || !launcherOk(combo)) return tx('Bu tuşlar bütün programlardan alınır, bu birleşim verilemez. Örnek: Alt+Shift+Space, Ctrl+Shift+K, Ctrl+F9.');
    const other = SHORTCUTS.find(([action, standard]) => (chosen[action] ?? standard) === combo);
    if (other) return tx('Bu tuş “{0}” için kullanılıyor.', tx(other[2]));
    change(combo);
    return null;
  };

  return (
    <>
      <Switch
        label={tx('Hızlı çubuk')}
        description={tx('KUZGUN açıkken her yerden: kasada arama, hesap, çeviri.')}
        checked={on}
        onChange={(value) => save({ launcher: value })}
      />
      {on && (
        <Rows
          plain
          name={tx('Hızlı çubuk')}
          rows={[{ action: LAUNCHER, label: tx('Hızlı çubuğu aç'), keys: comboName(keys), changed: LAUNCHER in chosen }]}
          onKey={record}
          onReset={() => save({ shortcuts: Object.fromEntries(Object.entries(chosen).filter(([action]) => action !== LAUNCHER)) })}
        />
      )}
      {on && status?.listening === false && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2 text-xs text-danger-ink">
          <p className="min-w-0 flex-1">{tx('{0} başka bir programda kayıtlı; hızlı çubuk bu tuşla açılmaz.', comboName(keys))}</p>
          {status.spare && <Button onClick={() => change(status.spare!)}>{tx('{0} kullan', comboName(status.spare))}</Button>}
        </div>
      )}
    </>
  );
}
