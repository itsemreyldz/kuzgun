// In the status bar while the screen is being recorded, from wherever the user is.

import { tx } from '../../lib/lang';
import { stopRecording, useRecording } from './capture';

export default function RecordingChip() {
  const since = useRecording((s) => s.since);
  if (since === null) return null;
  return (
    <button type="button" onClick={() => stopRecording()} className="telemetry shrink-0 cursor-pointer rounded border border-panic px-1.5 text-panic">
      {tx('● KAYIT • DURDUR')}
    </button>
  );
}
