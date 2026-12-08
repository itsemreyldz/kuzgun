// Deep focus: the sites to close, the pomodoro and the sound.

import { useEffect, useState } from 'react';
import { mark, tx } from '../../lib/lang';
import { bridge } from '../../lib/bridge';
import { Button, inputClass } from '../../components/ui';
import { complain } from './AddonsDrawer';
import { setSound, startFocus, stopFocus, useFocus } from './focusSession';
import { NOISES, type Noise } from './noise';
import { keep, useAddons } from './state';

const NAMES: Record<Noise, string> = { white: mark('Beyaz gürültü'), pink: mark('Pembe gürültü'), brown: mark('Kahverengi gürültü') };

const clock = (ms: number) => {
  const left = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
};

export default function Focus() {
  const blocked = useAddons((s) => s.data?.blocked);
  const { phase, until, sound } = useFocus();
  const [sites, setSites] = useState(() => (blocked ?? []).join('\n'));
  const [minutes, setMinutes] = useState(25);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (phase === 'idle') return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [phase, until]);

  const save = async () => {
    const data = await bridge.addonFocusSites(sites.split('\n'));
    keep(data);
    setSites(data.blocked.join('\n'));
  };
  const start = () => void save().then(() => startFocus(minutes)).catch(complain);

  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-xs text-ink-dim">
        {tx('Odak sürerken kapalı siteler (her satıra bir)')}
        <textarea value={sites} onChange={(e) => setSites(e.target.value)} disabled={phase === 'work'} className={`${inputClass} h-28 py-2 font-mono`} />
      </label>
      {phase === 'idle' ? (
        <>
          <select aria-label={tx('Odak süresi')} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={inputClass}>
            {[15, 25, 50, 90].map((m) => (
              <option key={m} value={m}>
                {tx('{0} dakika', m)}
              </option>
            ))}
          </select>
          <Button className="w-full" variant="primary" onClick={start}>
            {tx('Odağı başlat')}
          </Button>
        </>
      ) : (
        <div className="space-y-2 rounded-md border border-accent/40 p-3 text-center" data-testid="focus-running">
          <p className="telemetry text-ink-faint">{phase === 'work' ? tx('ODAK') : tx('MOLA')}</p>
          <p className="font-mono text-3xl" role="timer">
            {clock(until - now)}
          </p>
          <Button variant="quiet" onClick={() => void stopFocus().catch(complain)}>
            {tx('Bitir')}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label={tx('Ortam sesi')}>
        {NOISES.map((n) => (
          <Button key={n} aria-pressed={sound === n} variant={sound === n ? 'primary' : 'secondary'} onClick={() => setSound(sound === n ? null : n)}>
            {tx(NAMES[n])}
          </Button>
        ))}
      </div>
    </div>
  );
}
