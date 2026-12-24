// What the launcher window gets from the shell.

import type { Theme, VaultData } from '../../lib/types';
import type { Lang } from '../../lib/lang';

export interface LauncherContext {
  locked: boolean;
  lang: Lang;
  theme: Theme | null;
  look: NonNullable<VaultData['addons']>['look'] | null;
}

export interface LauncherHit {
  kind: 'login' | 'bookmark' | 'note' | 'history' | 'action';
  id: string;
  title: string;
  detail: string;
  url: string;
}
