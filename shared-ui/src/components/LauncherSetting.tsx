// "Alt+Space": the switch, and the truth when another program holds the keys.

import { useEffect, useState } from 'react';
import { bridge } from '../lib/bridge';
import { tx } from '../lib/lang';
import { useUI } from '../store';
import { Switch } from './ui';

export function LauncherSetting() {
  const settings = useUI((s) => s.vault?.data.settings);
  const [listening, setListening] = useState<boolean | null>(null);
  const on = settings?.launcher === true;

  const toggle = (value: boolean) => {
    if (!settings) return;
    setListening(null);
    void useUI
      .getState()
      .saveSettings({ ...settings, launcher: value })
      .then(() => bridge.launcherStatus())
      .then((s) => setListening(s.listening), () => {});
  };

  useEffect(() => {
    if (on) void bridge.launcherStatus().then((s) => setListening(s.listening), () => {});
  }, [on]);

  return (
    <>
      <Switch
        label={tx('Hızlı çubuk (Alt+Space)')}
        description={tx('KUZGUN açıkken her yerden: kasada arama, hesap, çeviri. Windows’un pencere menüsü kısayolunu alır.')}
        checked={on}
        onChange={toggle}
      />
      {on && listening === false && (
        <p role="alert" className="text-xs text-danger-ink">
          {tx('Alt+Space başka bir programda kayıtlı; o programda kapatıp bu anahtarı yeniden açın.')}
        </p>
      )}
    </>
  );
}
