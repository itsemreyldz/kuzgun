// What the launcher window starts with: the language and colours, then the bar.

import { bridge } from '../../lib/bridge';
import { loadLanguage } from '../../lib/lang';
import { applyVaultTheme } from '../../lib/theme';
import Launcher from './Launcher';

export async function launcherElement() {
  const context = await bridge.spotlightContext();
  await loadLanguage(context.lang);
  if (context.theme) applyVaultTheme({ theme: context.theme, addons: { on: [], look: context.look } });
  return <Launcher locked={context.locked} />;
}
