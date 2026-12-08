// In the status bar while a session or its break runs. Its clock ticks only then.

import { useEffect, useState } from 'react';
import { tx } from '../../lib/lang';
import { useFocus } from './focusSession';
import { openAddon } from './state';

export default function FocusChip() {
  const { phase, until } = useFocus();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase === 'idle') return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(tick);
  }, [phase, until]);
  if (phase === 'idle') return null;
  const minutes = Math.max(1, Math.ceil((until - now) / 60_000));
  return (
    <button type="button" onClick={() => openAddon('focus')} className="telemetry shrink-0 cursor-pointer rounded border border-accent/50 px-1.5 text-accent">
      {phase === 'work' ? tx('ODAK • {0} DK', minutes) : tx('MOLA • {0} DK', minutes)}
    </button>
  );
}
