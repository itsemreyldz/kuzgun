// What the add-ons keep, as the interface holds it, and which one is open.

import { create } from 'zustand';
import { bridge } from '../../lib/bridge';
import { activeTab, useUI } from '../../store';
import type { Addons } from './types';

export const useAddons = create<{ data: Addons | null; open: string | null }>(() => ({ data: null, open: null }));

/** Which add-ons are on also travels in the vault view: page events ask it. */
export const keep = (data: Addons) => {
  useAddons.setState({ data });
  useUI.setState((s) => (s.vault ? { vault: { ...s.vault, data: { ...s.vault.data, addons: { on: data.on, strip: data.strip, space_tunnels: data.space_tunnels, look: data.look } } } } : {}));
};

export const loadAddons = () => bridge.addonsGet().then(keep);

export function openAddon(id: string | null): void {
  useAddons.setState({ open: id });
  useUI.getState().setPanel('addons');
}

/** The open web page's tab, which page add-ons read. */
export function useWebTab(): { id: string; url: string } | null {
  const id = useUI((s) => activeTab(s)?.id);
  const url = useUI((s) => activeTab(s)?.url ?? '');
  return id && /^https?:/.test(url) ? { id, url } : null;
}

export const resetAddonsForTests = () => useAddons.setState({ data: null, open: null });
