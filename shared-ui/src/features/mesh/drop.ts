// KUZGUN Drop in the interface: what the other device sent on purpose, and sending from here.
// The shell keeps the list; this only mirrors it, and refreshes when the shell says it changed.

import { create } from 'zustand';
import { tx } from '../../lib/lang';
import { bridge, type DropArrival } from '../../lib/bridge';
import { problem } from '../../components/syncProblem';
import { useUI } from '../../store';
import { useMesh } from './state';

export const useDrop = create<{ items: DropArrival[] }>(() => ({ items: [] }));

export function refreshDrop(): Promise<void> {
  return bridge.dropInbox().then(
    (items) => useDrop.setState({ items }),
    () => {},
  );
}

export const resetDropForTests = () => useDrop.setState({ items: [] });

/** Send a page to the connected device. Without a bridge, the panel that opens one. */
export async function sendTabToDevice(url: string, title: string): Promise<void> {
  const ui = useUI.getState();
  if (useMesh.getState().state !== 'connected') {
    ui.showToast(tx('Önce diğer cihazla köprü kurun.'));
    ui.setPanel('sync');
    return;
  }
  try {
    await bridge.dropSendTab(url, title);
    ui.showToast(tx('Sekme diğer cihaza gönderildi.'));
  } catch (e) {
    ui.showToast(problem(e));
  }
}
