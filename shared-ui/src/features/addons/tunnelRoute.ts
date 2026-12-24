// Which tunnel a page goes through, and how that is changed. A tab's own tunnel
// wins over the one of its work space.

import { bridge } from '../../lib/bridge';
import { panes } from '../../lib/panes';
import { useUI, vaultTurn, type UIState } from '../../store';

/** The tunnel every tab of the work space on screen goes through, if any. */
export const spaceTunnel = (s: Pick<UIState, 'vault' | 'space'>): string | undefined => s.vault?.data.addons?.space_tunnels?.[s.space];

export const routeOf = (s: Pick<UIState, 'vault' | 'space'>, tab: { tunnel?: string }): string | undefined => tab.tunnel || spaceTunnel(s);

/** A tab keeps one route for its whole life: changing it opens the page anew in
 *  another tab, so nothing of the old engine is carried over. */
export function setTabTunnel(id: string, tunnel: string): void {
  const s = useUI.getState();
  const old = s.tabs.find((t) => t.id === id);
  if (!old || (old.tunnel ?? '') === tunnel) return;
  const next = s.newTab({ url: old.url, isPrivate: old.isPrivate, after: id, tag: old.tag, container: old.container, tunnel });
  useUI.setState((now) => ({ tabs: now.tabs.map((t) => (t.id === next ? { ...t, pinned: old.pinned } : t)) }));
  useUI.getState().closeTab(id);
}

export async function setSpaceTunnel(tunnel: string): Promise<void> {
  const space = useUI.getState().space;
  const keep = vaultTurn();
  keep(await bridge.addonTunnelSpace(space, tunnel));
}

/** The way out the user asks for when a tunnel cannot be used. */
export async function openWithoutTunnel(id: string): Promise<void> {
  const s = useUI.getState();
  if (spaceTunnel(s)) await setSpaceTunnel('');
  const tab = useUI.getState().tabs.find((t) => t.id === id);
  if (tab?.tunnel) setTabTunnel(id, '');
  else if (tab) useUI.setState((now) => ({ tabs: now.tabs.map((t) => (t.id === id ? { ...t, error: null } : t)) }));
  panes.invalidate();
}
