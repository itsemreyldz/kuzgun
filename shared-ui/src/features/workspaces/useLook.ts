import { useMemo } from 'react';
import { lookFor } from '../../lib/workspaces';
import { useUI } from '../../store';

/** The theme on screen: the general one with what the open work space changes. */
export function useLook() {
  const theme = useUI((s) => s.vault?.data.theme);
  const workspaces = useUI((s) => s.vault?.data.settings.workspaces);
  const space = useUI((s) => s.space);
  return useMemo(() => (theme && workspaces ? lookFor({ workspaces }, space, theme) : theme), [theme, workspaces, space]);
}
