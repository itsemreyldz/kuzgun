// In the status bar while another device is connected: it can receive what is
// copied, so it is never connected out of sight.

import { tx } from '../../lib/lang';
import { useUI } from '../../store';
import { useMesh } from './state';

export default function BridgeChip() {
  const connected = useMesh((s) => s.state === 'connected');
  if (!connected) return null;
  return (
    <button type="button" onClick={() => useUI.getState().setPanel('sync')} className="telemetry shrink-0 cursor-pointer rounded border border-accent/50 px-1.5 text-accent">
      {tx('KÖPRÜ AÇIK')}
    </button>
  );
}
