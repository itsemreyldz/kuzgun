// The live bridge as the interface sees it. The session lives in the shell; the
// listener is set up the first time the bridge panel is opened.

import { create } from 'zustand';
import { tx } from '../../lib/lang';
import { bridge, type MeshStatus } from '../../lib/bridge';
import { useUI } from '../../store';
import { refreshDrop } from './drop';

export const OFF: MeshStatus = { state: 'off', clip: false, tasks: true, shared: [] };

export const useMesh = create<MeshStatus>(() => OFF);

let watching = false;

export function watchMesh(): void {
  if (watching) return;
  watching = true;
  void bridge.onMesh((e) => {
    if (e.kind === 'closed') {
      if (useMesh.getState().state === 'connected') useUI.getState().showToast(tx('Köprü kapandı.'));
      useMesh.setState(OFF);
    } else if (e.kind === 'drop') {
      useUI.getState().showToast(tx('Diğer cihazdan bir şey geldi: Cihaz Eşitleme > Köprü.'));
      void refreshDrop();
    } else if (e.kind === 'clip') useUI.getState().showToast(tx('Diğer cihazın panosu geldi.'));
    else void bridge.meshStatus().then((s) => useMesh.setState(s));
  });
  // Locking closes the session in the shell without a word.
  useUI.subscribe((s) => {
    if (s.phase !== 'unlocked' && useMesh.getState().state !== 'off') useMesh.setState(OFF);
  });
}

export const resetMeshForTests = () => {
  watching = false;
  useMesh.setState(OFF);
};
