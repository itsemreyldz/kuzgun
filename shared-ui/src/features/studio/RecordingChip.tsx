// In the status bar, or in the top bar when that is hidden, while the screen is being recorded, from wherever the user is.

import { tx } from '../../lib/lang';
import { stopRecording, useRecording } from './capture';

export default function RecordingChip() {
  const since = useRecording((s) => s.since);
  if (since === null) return null;
  return (
    <button type="button" onClick={() => stopRecording()} className="telemetry shrink-0 cursor-pointer rounded border border-ghost px-1.5 text-danger-ink">
      {tx('● Kayıt • Durdur')}
    </button>
  );
}
